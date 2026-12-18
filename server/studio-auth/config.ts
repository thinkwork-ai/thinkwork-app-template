/**
 * Environment contract for ThinkWork Studio OIDC relying-party authentication and shell chrome.
 */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Default custom-scheme mobile redirect URI allowlist.
 * Kept empty (fail-closed) in the template so each app explicitly declares its own custom schemes
 * via `STUDIO_MOBILE_REDIRECT_URIS` (comma-separated, e.g. `myapp://auth`).
 */
export const DEFAULT_STUDIO_MOBILE_REDIRECT_URIS: readonly string[] = [];

const DISALLOWED_MOBILE_SCHEMES = new Set([
  "http",
  "https",
  "javascript",
  "data",
  "file",
  "about",
  "blob",
]);

const CUSTOM_SCHEME_RE = /^[a-z][a-z0-9+.-]*$/;

function parseOrigin(
  raw: string | undefined,
  options: { allowLoopbackHttp?: boolean } = {},
): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    const isHttps = url.protocol === "https:";
    const isAllowedHttp =
      options.allowLoopbackHttp === true &&
      url.protocol === "http:" &&
      LOOPBACK_HOSTS.has(url.hostname);
    if (!isHttps && !isAllowedHttp) return null;
    if (
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Validates a custom-scheme mobile redirect URI (`<scheme>://<host>[/<path>]`) with no query,
 * no fragment, no credentials, and a non-web custom scheme.
 */
export function parseMobileRedirectUri(raw: string | undefined): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || /[\s\x00-\x1f\x7f\\?#]/.test(value)) return null;
  const sepIdx = value.indexOf("://");
  if (sepIdx <= 0) return null;
  const scheme = value.slice(0, sepIdx);
  if (!CUSTOM_SCHEME_RE.test(scheme) || DISALLOWED_MOBILE_SCHEMES.has(scheme)) {
    return null;
  }
  const rest = value.slice(sepIdx + 3);
  const slashIdx = rest.indexOf("/");
  const authority = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
  if (!authority || authority.includes("@")) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== `${scheme}:` ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.href !== value
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

/**
 * Exact custom-scheme redirect URI allowlist for native mobile OIDC relay.
 * Defaults to `DEFAULT_STUDIO_MOBILE_REDIRECT_URIS`; overridden when
 * `STUDIO_MOBILE_REDIRECT_URIS` is set to a comma-separated list of custom-scheme URIs.
 */
export function studioMobileRedirectUris(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const raw = env.STUDIO_MOBILE_REDIRECT_URIS;
  if (raw === undefined || raw.trim() === "") {
    return [...DEFAULT_STUDIO_MOBILE_REDIRECT_URIS];
  }
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const parsed = parseMobileRedirectUri(part);
    if (parsed) seen.add(parsed);
  }
  return [...seen];
}

export function isAllowedMobileRedirectUri(
  value: unknown,
  env: NodeJS.ProcessEnv = process.env,
): value is string {
  if (typeof value !== "string") return false;
  const parsed = parseMobileRedirectUri(value);
  if (!parsed || parsed !== value) return false;
  return studioMobileRedirectUris(env).includes(value);
}

/**
 * The Studio Better Auth OIDC issuer (`STUDIO_IDENTITY_ISSUER`), e.g. `https://auth.factory.thinkwork.ai`.
 * Requires `https:` in production; allows loopback `http:` only outside production.
 */
export function studioIdentityIssuer(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  return parseOrigin(env.STUDIO_IDENTITY_ISSUER, {
    allowLoopbackHttp: env.NODE_ENV !== "production",
  });
}

/** The application identifier registered with Studio (`STUDIO_APP_ID`). */
export function studioAppId(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = env.STUDIO_APP_ID?.trim();
  return value && value.length > 0 ? value : null;
}

/** Human-readable app name shown in `<AppHeader />` and page titles (`STUDIO_APP_NAME`). */
export function studioAppName(env: NodeJS.ProcessEnv = process.env): string {
  return env.STUDIO_APP_NAME?.trim() || "ThinkWork App";
}

/** Optional Studio base origin (`STUDIO_URL`) used by `<AppHeader />` to load the app switcher. */
export function studioUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  return parseOrigin(env.STUDIO_URL, {
    allowLoopbackHttp: env.NODE_ENV !== "production",
  });
}

/** Optional Feedback form URL (`STUDIO_FEEDBACK_URL`) rendered as a header button when set. */
export function studioFeedbackUrl(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const value = env.STUDIO_FEEDBACK_URL?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/** Optional environment badge label (`STUDIO_ENVIRONMENT`, e.g. Staging / Production). */
export function studioEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const value = env.STUDIO_ENVIRONMENT?.trim();
  return value || null;
}

/**
 * Public origin of this app: `BETTER_AUTH_URL` or `APP_URL`, falling back to the request URL
 * in local development. Never trusts forwarded Host headers.
 */
export function publicOrigin(
  requestUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const configured = env.BETTER_AUTH_URL?.trim() || env.APP_URL?.trim();
  return new URL(configured || requestUrl).origin;
}

/**
 * Offline local dev bypass: strictly disabled in production and whenever `STUDIO_IDENTITY_ISSUER`
 * is set. Requires explicit `AGENT_NATIVE_LOCAL_DEV_BYPASS=1` in local `.env`.
 */
export function isLocalDevBypassAllowed(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    env.NODE_ENV !== "production" &&
    studioIdentityIssuer(env) === null &&
    env.AGENT_NATIVE_LOCAL_DEV_BYPASS?.trim() === "1"
  );
}
