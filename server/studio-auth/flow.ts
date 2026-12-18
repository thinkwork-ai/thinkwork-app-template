/**
 * ThinkWork Studio Better Auth OIDC + PKCE S256 relying-party flow:
 * - `GET /_app-auth/start`: mints signed state cookie, derives PKCE S256 challenge & nonce
 *   via HMAC-SHA256 with `BETTER_AUTH_SECRET`, and redirects 302 to Studio's authorize endpoint.
 * - `GET /_app-auth/mobile-start`: validates mobile custom-scheme `redirect_uri` & client PKCE
 *   challenge, stores them in the signed state cookie, and redirects 302 to Studio using this
 *   app's HTTPS `/_app-auth/callback`.
 * - `GET /_app-auth/callback`: validates & clears state cookie, exchanges code + verifier,
 *   verifies RS256 ID token + ThinkWork access claims. For browser flows, JIT-provisions local
 *   Better Auth records, issues a framework session, saves Studio claims, and redirects 303.
 *   For mobile flows, stores verified claims in a 60s single-use PKCE handoff row and redirects
 *   302 back to the allowlisted custom-scheme URI without setting browser session cookies.
 * - `POST /_app-auth/mobile-exchange`: atomically consumes the single-use handoff code, verifies
 *   PKCE S256 `code_verifier` + `redirect_uri` + TTL, and only then mints a local session and
 *   returns `{ token, expiresAt, expiresAtMs, appId, orgId, user }`.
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
  readBody,
  setCookie,
  setResponseHeader,
  setResponseStatus,
} from "h3";

import {
  isAllowedMobileRedirectUri,
  isLocalDevBypassAllowed,
  publicOrigin,
  studioAppId,
  studioAppName,
  studioIdentityIssuer,
} from "./config.js";
import { APP_AUTH_CALLBACK, APP_AUTH_START } from "./paths.js";
import {
  consumeStudioMobileHandoff,
  jitProvisionMember,
  pruneExpiredStudioAuthSessions,
  pruneExpiredStudioMobileHandoffs,
  saveStudioAuthSession,
  saveStudioMobileHandoff,
} from "./session-store.js";
import { sameText, verifyStudioIdToken } from "./verify.js";

const STATE_COOKIE_PATH = "/_app-auth";
const STATE_TTL_MS = 10 * 60_000;
const MOBILE_HANDOFF_TTL_MS = 60_000;
const TOKEN_TIMEOUT_MS = 10_000;
const PROCESS_FALLBACK_SECRET = randomBytes(32).toString("base64url");

const PKCE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
const PKCE_VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const CLIENT_STATE_RE = /^[A-Za-z0-9._~-]{16,256}$/;
const SAFE_OIDC_ERROR_RE = /^[A-Za-z0-9_]{1,64}$/;

interface MobileAuthState {
  redirectUri: string;
  codeChallenge: string;
  clientState: string;
}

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
  mobile?: MobileAuthState,
): string {
  const body: {
    s: string;
    r: string;
    t: number;
    m?: { u: string; c: string; cs: string };
  } = { s: state, r: returnTo, t: nowMs };
  if (mobile) {
    body.m = {
      u: mobile.redirectUri,
      c: mobile.codeChallenge,
      cs: mobile.clientState,
    };
  }
  const payload = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  return `${payload}.${derive("state-cookie", payload)}`;
}

function decodeStateCookie(
  raw: string | undefined,
  nowMs: number,
): { state: string; returnTo: string; mobile?: MobileAuthState } | null {
  const [payload, mac, extra] = (raw ?? "").split(".");
  if (!payload || !mac || extra !== undefined) return null;
  if (!sameText(mac, derive("state-cookie", payload))) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { s?: unknown; r?: unknown; t?: unknown; m?: unknown };
    if (
      typeof parsed.s !== "string" ||
      typeof parsed.r !== "string" ||
      typeof parsed.t !== "number"
    ) {
      return null;
    }
    if (parsed.t > nowMs || nowMs - parsed.t > STATE_TTL_MS) return null;
    let mobile: MobileAuthState | undefined;
    if (parsed.m !== undefined) {
      if (!parsed.m || typeof parsed.m !== "object" || Array.isArray(parsed.m)) {
        return null;
      }
      const m = parsed.m as { u?: unknown; c?: unknown; cs?: unknown };
      if (
        !isAllowedMobileRedirectUri(m.u) ||
        typeof m.c !== "string" ||
        !PKCE_CHALLENGE_RE.test(m.c) ||
        typeof m.cs !== "string" ||
        !CLIENT_STATE_RE.test(m.cs)
      ) {
        return null;
      }
      mobile = { redirectUri: m.u, codeChallenge: m.c, clientState: m.cs };
    }
    return { state: parsed.s, returnTo: sanitizeReturnPath(parsed.r), mobile };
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

function jsonError(event: H3Event, status: number, error: string): { error: string } {
  setResponseStatus(event, status);
  setResponseHeader(event, "cache-control", "no-store");
  return { error };
}

function redirectMobileCallback(
  event: H3Event,
  mobile: MobileAuthState,
  params: { code: string } | { error: string },
): string {
  const qs = new URLSearchParams();
  if ("code" in params) {
    qs.set("code", params.code);
  } else {
    qs.set("error", params.error);
  }
  qs.set("client_state", mobile.clientState);
  setResponseStatus(event, 302);
  setResponseHeader(event, "location", `${mobile.redirectUri}?${qs.toString()}`);
  setResponseHeader(event, "cache-control", "no-store");
  setResponseHeader(event, "referrer-policy", "no-referrer");
  return "";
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

function startStudioOidcRedirect(
  event: H3Event,
  options: {
    issuer: string;
    appId: string;
    returnTo: string;
    again: boolean;
    nowMs: number;
    mobile?: MobileAuthState;
  },
): string {
  const state = randomBytes(32).toString("base64url");
  const origin = publicOrigin(event.url.href);
  const secure = origin.startsWith("https:");

  setCookie(
    event,
    stateCookieName(state),
    encodeStateCookie(state, options.returnTo, options.nowMs, options.mobile),
    {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: STATE_COOKIE_PATH,
      maxAge: STATE_TTL_MS / 1000,
    },
  );

  const verifier = derive("pkce", state);
  const authorize = new URLSearchParams({
    client_id: options.appId,
    redirect_uri: `${origin}${APP_AUTH_CALLBACK}`,
    response_type: "code",
    scope: "openid email profile",
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: "S256",
    state,
    nonce: derive("nonce", state),
  });
  if (options.again) {
    authorize.set("prompt", "login");
  }

  setResponseStatus(event, 302);
  setResponseHeader(
    event,
    "location",
    `${options.issuer}/api/auth/oauth2/authorize?${authorize.toString()}`,
  );
  setResponseHeader(event, "cache-control", "no-store");
  setResponseHeader(event, "referrer-policy", "no-referrer");
  return "";
}

/** `GET /_app-auth/start`: initiates Studio Better Auth OIDC + PKCE S256 sign-in. */
export function startStudioAuth(
  event: H3Event,
  nowMs = Date.now(),
): unknown {
  const issuer = studioIdentityIssuer();
  const appId = studioAppId();
  if (!issuer || !appId) {
    return jsonError(event, 404, "not_found");
  }

  const query = getQuery(event);
  return startStudioOidcRedirect(event, {
    issuer,
    appId,
    returnTo: resolveReturnPath(query.return, query.c),
    again: query.again === "1",
    nowMs,
  });
}

/**
 * `GET /_app-auth/mobile-start`: initiates Studio OIDC sign-in for a native mobile app by
 * bouncing through this app's registered HTTPS `/_app-auth/callback` with a client PKCE challenge.
 */
export function startMobileStudioAuth(
  event: H3Event,
  nowMs = Date.now(),
): unknown {
  const issuer = studioIdentityIssuer();
  const appId = studioAppId();
  if (!issuer || !appId) {
    return jsonError(event, 404, "not_found");
  }

  const query = getQuery(event);
  if (!isAllowedMobileRedirectUri(query.redirect_uri)) {
    return jsonError(event, 400, "invalid_redirect_uri");
  }

  if (
    query.code_challenge_method !== undefined &&
    query.code_challenge_method !== "S256"
  ) {
    return jsonError(event, 400, "invalid_code_challenge");
  }

  if (
    typeof query.code_challenge !== "string" ||
    !PKCE_CHALLENGE_RE.test(query.code_challenge)
  ) {
    return jsonError(event, 400, "invalid_code_challenge");
  }

  if (
    typeof query.client_state !== "string" ||
    !CLIENT_STATE_RE.test(query.client_state)
  ) {
    return jsonError(event, 400, "invalid_client_state");
  }

  return startStudioOidcRedirect(event, {
    issuer,
    appId,
    returnTo: DEFAULT_HOME_PATH,
    again: query.again === "1",
    nowMs,
    mobile: {
      redirectUri: query.redirect_uri,
      codeChallenge: query.code_challenge,
      clientState: query.client_state,
    },
  });
}

/** `GET /_app-auth/callback`: exchanges the OIDC code, verifies claims, and issues a local session or mobile handoff. */
export async function finishStudioAuth(
  event: H3Event,
  nowMs = Date.now(),
): Promise<unknown> {
  const issuer = studioIdentityIssuer();
  const appId = studioAppId();
  if (!issuer || !appId) {
    return jsonError(event, 404, "not_found");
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

  const rawError = typeof query.error === "string" ? query.error : "";
  if (rawError || typeof query.code !== "string" || !query.code) {
    if (kept.mobile) {
      const errorCode = SAFE_OIDC_ERROR_RE.test(rawError)
        ? rawError
        : "access_denied";
      return redirectMobileCallback(event, kept.mobile, { error: errorCode });
    }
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
    if (kept.mobile) {
      return redirectMobileCallback(event, kept.mobile, {
        error: exchanged.code,
      });
    }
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
    if (kept.mobile) {
      return redirectMobileCallback(event, kept.mobile, {
        error: "access_denied",
      });
    }
    return renderAuthMessagePage(
      event,
      403,
      "Access denied",
      "The identity token was rejected or did not authorize access to this application.",
      retryHref,
    );
  }

  if (kept.mobile) {
    const handoffCode = randomBytes(32).toString("base64url");
    await saveStudioMobileHandoff({
      handoffCode,
      pkceChallenge: kept.mobile.codeChallenge,
      redirectUri: kept.mobile.redirectUri,
      studioSubject: identity.sub,
      orgId: identity.orgId,
      appId: identity.appId,
      email: identity.email,
      name: identity.name,
      dataDomains: identity.dataDomains,
      geiSteward: identity.geiSteward,
      idToken: identity.idToken,
      idTokenExpiresAt: identity.expMs,
      expiresAt: nowMs + MOBILE_HANDOFF_TTL_MS,
      nowMs,
    });
    void pruneExpiredStudioMobileHandoffs(nowMs).catch(() => undefined);
    return redirectMobileCallback(event, kept.mobile, { code: handoffCode });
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
 * `POST /_app-auth/mobile-exchange`: redeems a single-use mobile handoff code with its PKCE
 * S256 `code_verifier`, provisions the member, mints a local session, and returns JSON credentials.
 */
export async function exchangeMobileStudioAuth(
  event: H3Event,
  nowMs = Date.now(),
): Promise<unknown> {
  const issuer = studioIdentityIssuer();
  const appId = studioAppId();
  if (!issuer || !appId) {
    return jsonError(event, 404, "not_found");
  }

  const rawBody = await readBody(event).catch(() => null);
  const body =
    rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;

  if (!body) {
    return jsonError(event, 400, "invalid_grant");
  }

  if (!isAllowedMobileRedirectUri(body.redirect_uri)) {
    return jsonError(event, 400, "invalid_redirect_uri");
  }

  const code = typeof body.code === "string" ? body.code : "";
  const codeVerifier =
    typeof body.code_verifier === "string" ? body.code_verifier : "";

  if (
    !code ||
    code.length > 256 ||
    !PKCE_VERIFIER_RE.test(codeVerifier)
  ) {
    return jsonError(event, 400, "invalid_grant");
  }

  const handoff = await consumeStudioMobileHandoff(code);
  void pruneExpiredStudioMobileHandoffs(nowMs).catch(() => undefined);

  if (!handoff) {
    return jsonError(event, 400, "invalid_grant");
  }

  const computedChallenge = pkceChallenge(codeVerifier);
  if (
    handoff.expiresAt <= nowMs ||
    handoff.idTokenExpiresAt <= nowMs ||
    !sameText(handoff.appId, appId) ||
    !sameText(handoff.redirectUri, body.redirect_uri) ||
    !sameText(computedChallenge, handoff.pkceChallenge)
  ) {
    return jsonError(event, 400, "invalid_grant");
  }

  const member = await jitProvisionMember({
    email: handoff.memberEmail,
    name: handoff.memberName,
    orgId: handoff.orgId,
    nowMs,
  });

  const session = await createBetterAuthSessionForEmail(member.email);
  if (!session) {
    return jsonError(event, 500, "session_failed");
  }

  await addSession(session.token, member.email);
  await setActiveOrgId(member.email, member.orgId, "studio-oidc-mobile", event);

  await saveStudioAuthSession({
    sessionToken: session.token,
    userId: member.userId,
    orgId: member.orgId,
    appId: handoff.appId,
    email: member.email,
    dataDomains: handoff.dataDomains,
    geiSteward: handoff.geiSteward,
    idToken: handoff.idToken,
    expiresAt: handoff.idTokenExpiresAt,
    nowMs,
  });

  void pruneExpiredStudioAuthSessions(nowMs).catch(() => undefined);

  setResponseStatus(event, 200);
  setResponseHeader(event, "cache-control", "no-store");
  return {
    token: session.token,
    expiresAt: new Date(handoff.idTokenExpiresAt).toISOString(),
    expiresAtMs: handoff.idTokenExpiresAt,
    appId: handoff.appId,
    orgId: handoff.orgId,
    user: {
      id: member.userId,
      email: member.email,
      name: handoff.memberName,
    },
  };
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
