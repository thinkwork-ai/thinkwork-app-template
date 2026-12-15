/**
 * Environment contract for ThinkWork Studio OIDC relying-party authentication and shell chrome.
 */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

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
