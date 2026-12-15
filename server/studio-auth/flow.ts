/**
 * ThinkWork Studio Better Auth OIDC + PKCE S256 relying-party flow:
 * - `GET /_app-auth/start`: mints signed state cookie, derives PKCE S256 challenge & nonce
 *   via HMAC-SHA256 with `BETTER_AUTH_SECRET`, and redirects 302 to Studio's authorize endpoint.
 * - `GET /_app-auth/callback`: validates & clears state cookie, exchanges code + verifier,
 *   verifies RS256 ID token + ThinkWork access claims, JIT-provisions local Better Auth records,
 *   issues a framework session, saves Studio claims in `studio_auth_sessions`, and redirects 303.
 * - `POST /_app-auth/local-dev`: offline-only dev bypass when `STUDIO_IDENTITY_ISSUER` is unset
 *   and `AGENT_NATIVE_LOCAL_DEV_BYPASS=1` (strictly disabled in production).
 */
import { createHash, createHmac, randomBytes } from "node:crypto";

import { setActiveOrgId } from "@agent-native/core/org";
import {
  addSession,
  createBetterAuthSessionForEmail,
  setFirstRunOnboardingCookie,
  setFrameworkSessionCookie,
} from "@agent-native/core/server";
import {
  deleteCookie,
  getCookie,
  getQuery,
  type H3Event,
  setCookie,
  setResponseHeader,
  setResponseStatus,
} from "h3";

import {
  isLocalDevBypassAllowed,
  publicOrigin,
  studioAppId,
  studioAppName,
  studioIdentityIssuer,
} from "./config.js";
import { APP_AUTH_CALLBACK, APP_AUTH_START } from "./paths.js";
import {
  jitProvisionMember,
  pruneExpiredStudioAuthSessions,
  saveStudioAuthSession,
} from "./session-store.js";
import { sameText, verifyStudioIdToken } from "./verify.js";

const STATE_COOKIE_PATH = "/_app-auth";
const STATE_TTL_MS = 10 * 60_000;
const TOKEN_TIMEOUT_MS = 10_000;
const PROCESS_FALLBACK_SECRET = randomBytes(32).toString("base64url");

function signingSecret(): string {
  return process.env.BETTER_AUTH_SECRET?.trim() || PROCESS_FALLBACK_SECRET;
}

function derive(purpose: string, value: string): string {
  return createHmac("sha256", signingSecret())
    .update(`thinkwork-studio-oidc-${purpose}:${value}`, "utf8")
    .digest("base64url");
}

function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

function stateCookieName(state: string): string {
  return `tw_app_auth_${derive("cookie-name", state).slice(0, 16)}`;
}

const DEFAULT_HOME_PATH = "/home";
const MAX_CONTINUATION_TOKEN = 512;

function isAuthLoopPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/sign-in" ||
    pathname === "/_agent-native/sign-in" ||
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname.startsWith("/_app-auth")
  );
}

/** Validates a relative in-app return path; rejects external origins, protocol-relative URLs, and auth loops. */
export function sanitizeReturnPath(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_HOME_PATH;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/")) return DEFAULT_HOME_PATH;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return DEFAULT_HOME_PATH;
  }
  const qIdx = trimmed.indexOf("?");
  const hIdx = trimmed.indexOf("#");
  const cut =
    qIdx >= 0 && hIdx >= 0
      ? Math.min(qIdx, hIdx)
      : qIdx >= 0
        ? qIdx
        : hIdx;
  const pathname = cut >= 0 ? trimmed.slice(0, cut) : trimmed;
  if (isAuthLoopPath(pathname)) return DEFAULT_HOME_PATH;
  return trimmed;
}

/** Decodes `@agent-native/core`'s `?c=` base64url sign-in continuation token, falling back to `?return=`. */
export function resolveReturnPath(
  legacyReturn: unknown,
  continuation?: unknown,
): string {
  if (
    typeof continuation === "string" &&
    continuation.length > 0 &&
    continuation.length <= MAX_CONTINUATION_TOKEN
  ) {
    try {
      const decoded = decodeURIComponent(
        Buffer.from(continuation, "base64url").toString("ascii"),
      );
      const sanitized = sanitizeReturnPath(decoded);
      if (sanitized !== DEFAULT_HOME_PATH || decoded.trim() === DEFAULT_HOME_PATH) {
        return sanitized;
      }
    } catch {
      // Fall through to legacyReturn.
    }
  }
  return sanitizeReturnPath(legacyReturn);
}

function encodeStateCookie(
  state: string,
  returnTo: string,
  nowMs: number,
): string {
  const payload = Buffer.from(
    JSON.stringify({ s: state, r: returnTo, t: nowMs }),
    "utf8",
  ).toString("base64url");
  return `${payload}.${derive("state-cookie", payload)}`;
}

function decodeStateCookie(
  raw: string | undefined,
  nowMs: number,
): { state: string; returnTo: string } | null {
  const [payload, mac, extra] = (raw ?? "").split(".");
  if (!payload || !mac || extra !== undefined) return null;
  if (!sameText(mac, derive("state-cookie", payload))) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { s?: unknown; r?: unknown; t?: unknown };
    if (
      typeof parsed.s !== "string" ||
      typeof parsed.r !== "string" ||
      typeof parsed.t !== "number"
    ) {
      return null;
    }
    if (parsed.t > nowMs || nowMs - parsed.t > STATE_TTL_MS) return null;
    return { state: parsed.s, returnTo: sanitizeReturnPath(parsed.r) };
  } catch {
    return null;
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderAuthMessagePage(
  event: H3Event,
  status: number,
  heading: string,
  body: string,
  retryHref?: string,
): string {
  setResponseStatus(event, status);
  setResponseHeader(event, "content-type", "text/html; charset=utf-8");
  setResponseHeader(event, "cache-control", "no-store");
  const title = escapeHtml(studioAppName());
  const retry = retryHref
    ? `<p style="margin-top:20px"><a href="${escapeHtml(retryHref)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#171717;color:#fafafa;text-decoration:none;font-weight:500">Sign in with ThinkWork</a></p>`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#fafafa;color:#171717"><main style="max-width:420px;padding:32px;background:#fff;border:1px solid #e5e5e5;border-radius:12px"><h1 style="margin:0 0 8px;font-size:18px">${escapeHtml(heading)}</h1><p style="margin:0;color:#525252;line-height:1.5;font-size:14px">${escapeHtml(body)}</p>${retry}</main></body></html>`;
}

function callbackUrl(event: H3Event): string {
  return `${publicOrigin(event.url.href)}${APP_AUTH_CALLBACK}`;
}

type TokenExchangeResult =
  | { ok: true; idToken: string }
  | { ok: false; code: "invalid_grant" | "token_failed" | "unreachable" };

async function exchangeCode(
  issuer: string,
  form: Record<string, string>,
): Promise<TokenExchangeResult> {
  let response: Response;
  try {
    response = await fetch(`${issuer}/api/auth/oauth2/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: new URLSearchParams(form).toString(),
      redirect: "error",
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, code: "unreachable" };
  }

  const body = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (response.ok && typeof body.id_token === "string") {
    return { ok: true, idToken: body.id_token };
  }
  return {
    ok: false,
    code: body.error === "invalid_grant" ? "invalid_grant" : "token_failed",
  };
}

/** `GET /_app-auth/start`: initiates Studio Better Auth OIDC + PKCE S256 sign-in. */
export function startStudioAuth(
  event: H3Event,
  nowMs = Date.now(),
): unknown {
  const issuer = studioIdentityIssuer();
  const appId = studioAppId();
  if (!issuer || !appId) {
    setResponseStatus(event, 404);
    return { error: "not_found" };
  }

  const query = getQuery(event);
  const returnTo = resolveReturnPath(query.return, query.c);
  const state = randomBytes(32).toString("base64url");
  const origin = publicOrigin(event.url.href);
  const secure = origin.startsWith("https:");

  setCookie(event, stateCookieName(state), encodeStateCookie(state, returnTo, nowMs), {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: STATE_COOKIE_PATH,
    maxAge: STATE_TTL_MS / 1000,
  });

  const verifier = derive("pkce", state);
  const authorize = new URLSearchParams({
    client_id: appId,
    redirect_uri: `${origin}${APP_AUTH_CALLBACK}`,
    response_type: "code",
    scope: "openid email profile",
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: "S256",
    state,
    nonce: derive("nonce", state),
  });
  if (query.again === "1") {
    authorize.set("prompt", "login");
  }

  setResponseStatus(event, 302);
  setResponseHeader(
    event,
    "location",
    `${issuer}/api/auth/oauth2/authorize?${authorize.toString()}`,
  );
  setResponseHeader(event, "cache-control", "no-store");
  setResponseHeader(event, "referrer-policy", "no-referrer");
  return "";
}

/** `GET /_app-auth/callback`: exchanges the OIDC code, verifies claims, and issues a local session. */
export async function finishStudioAuth(
  event: H3Event,
  nowMs = Date.now(),
): Promise<unknown> {
  const issuer = studioIdentityIssuer();
  const appId = studioAppId();
  if (!issuer || !appId) {
    setResponseStatus(event, 404);
    return { error: "not_found" };
  }

  const query = getQuery(event);
  const stateParam = typeof query.state === "string" ? query.state : "";
  const cookieName = stateParam ? stateCookieName(stateParam) : null;
  const kept = cookieName
    ? decodeStateCookie(getCookie(event, cookieName), nowMs)
    : null;
  const secure = publicOrigin(event.url.href).startsWith("https:");

  if (cookieName) {
    deleteCookie(event, cookieName, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: STATE_COOKIE_PATH,
    });
  }

  if (!kept || !stateParam || !sameText(stateParam, kept.state)) {
    return renderAuthMessagePage(
      event,
      400,
      "Sign-in could not be completed",
      "Your sign-in session expired or did not match. Please start sign-in again.",
      APP_AUTH_START,
    );
  }

  const retryHref = `${APP_AUTH_START}?${new URLSearchParams({
    return: kept.returnTo,
    again: "1",
  }).toString()}`;

  if (typeof query.code !== "string" || !query.code) {
    return renderAuthMessagePage(
      event,
      403,
      "Access required",
      "You do not currently have access to this application in ThinkWork Studio.",
      retryHref,
    );
  }

  const exchanged = await exchangeCode(issuer, {
    grant_type: "authorization_code",
    code: query.code,
    redirect_uri: callbackUrl(event),
    client_id: appId,
    code_verifier: derive("pkce", kept.state),
  });

  if (!exchanged.ok) {
    if (exchanged.code === "invalid_grant") {
      return renderAuthMessagePage(
        event,
        403,
        "Access required",
        "ThinkWork Studio did not grant access to this application for your account.",
        retryHref,
      );
    }
    return renderAuthMessagePage(
      event,
      502,
      "Sign-in did not finish",
      "Could not complete token exchange with ThinkWork Studio. Please try again.",
      retryHref,
    );
  }

  const identity = await verifyStudioIdToken(exchanged.idToken, {
    issuer,
    appId,
    nonce: derive("nonce", kept.state),
    now: nowMs,
  });

  if (!identity) {
    return renderAuthMessagePage(
      event,
      403,
      "Access denied",
      "The identity token was rejected or did not authorize access to this application.",
      retryHref,
    );
  }

  const member = await jitProvisionMember({
    email: identity.email,
    name: identity.name,
    orgId: identity.orgId,
    nowMs,
  });

  const session = await createBetterAuthSessionForEmail(member.email);
  if (!session) {
    return renderAuthMessagePage(
      event,
      500,
      "Session error",
      "Could not create a local application session. Please try again.",
      retryHref,
    );
  }

  setFrameworkSessionCookie(event, session.token);
  setFirstRunOnboardingCookie(event);
  await addSession(session.token, member.email);
  await setActiveOrgId(member.email, member.orgId, "studio-oidc", event);

  await saveStudioAuthSession({
    sessionToken: session.token,
    userId: member.userId,
    orgId: member.orgId,
    appId: identity.appId,
    email: member.email,
    dataDomains: identity.dataDomains,
    geiSteward: identity.geiSteward,
    idToken: identity.idToken,
    expiresAt: identity.expMs,
    nowMs,
  });

  void pruneExpiredStudioAuthSessions(nowMs).catch(() => undefined);

  setResponseStatus(event, 303);
  setResponseHeader(event, "location", kept.returnTo);
  setResponseHeader(event, "cache-control", "no-store");
  setResponseHeader(event, "referrer-policy", "no-referrer");
  return "";
}

/**
 * `POST /_app-auth/local-dev`: offline development helper only.
 * Returns 404 in production or whenever `STUDIO_IDENTITY_ISSUER` is configured.
 */
export async function localDevSignIn(
  event: H3Event,
  nowMs = Date.now(),
): Promise<unknown> {
  if (!isLocalDevBypassAllowed()) {
    setResponseStatus(event, 404);
    return { error: "not_found" };
  }

  const email = "dev@local.thinkwork.test";
  const orgId = "org-local-dev";
  const appId = studioAppId() ?? "app-local-dev";

  const member = await jitProvisionMember({
    email,
    name: "Local Developer",
    orgId,
    orgName: "Local Dev Organization",
    nowMs,
  });

  const session = await createBetterAuthSessionForEmail(member.email);
  if (!session) {
    setResponseStatus(event, 500);
    return { error: "session_failed" };
  }

  setFrameworkSessionCookie(event, session.token);
  setFirstRunOnboardingCookie(event);
  await addSession(session.token, member.email);
  await setActiveOrgId(member.email, member.orgId, "local-dev-bypass", event);

  await saveStudioAuthSession({
    sessionToken: session.token,
    userId: member.userId,
    orgId: member.orgId,
    appId,
    email: member.email,
    dataDomains: ["local-dev"],
    geiSteward: false,
    idToken: "",
    expiresAt: nowMs + 24 * 60 * 60_000,
    nowMs,
  });

  setResponseStatus(event, 303);
  setResponseHeader(event, "location", DEFAULT_HOME_PATH);
  setResponseHeader(event, "cache-control", "no-store");
  return "";
}
