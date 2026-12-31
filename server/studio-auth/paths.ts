/**
 * Public routes owned by the Studio Better Auth OIDC relying party.
 * Kept separate from `./flow.ts` so `server/plugins/auth.ts` and middleware can import them
 * without loading crypto or DB modules early.
 */
export const APP_AUTH_START = "/_app-auth/start";
export const APP_AUTH_CALLBACK = "/_app-auth/callback";
export const APP_AUTH_LOCAL_DEV = "/_app-auth/local-dev";
export const APP_AUTH_MOBILE_START = "/_app-auth/mobile-start";
export const APP_AUTH_MOBILE_EXCHANGE = "/_app-auth/mobile-exchange";

/** On the framework's session read: the seconds before the Studio sign-in ends. */
export const SESSION_SECONDS_LEFT_HEADER = "x-studio-session-seconds-left";

export const APP_AUTH_PUBLIC_PATHS = [
  APP_AUTH_START,
  APP_AUTH_CALLBACK,
  APP_AUTH_LOCAL_DEV,
  APP_AUTH_MOBILE_START,
  APP_AUTH_MOBILE_EXCHANGE,
] as const;

/**
 * Local password sign-up, login, magic-link, and stock social auth routes blocked with 404
 * whenever Studio OIDC (`STUDIO_IDENTITY_ISSUER`) is configured.
 */
export const BLOCKED_LOCAL_AUTH_MOUNTS = [
  "/_agent-native/auth/register",
  "/_agent-native/auth/login",
  "/_agent-native/auth/magic-link",
  "/_agent-native/auth/ba/sign-up",
  "/_agent-native/auth/ba/sign-in",
  "/_agent-native/auth/ba/magic-link",
  "/_agent-native/auth/ba/link-social",
  "/_agent-native/auth/ba/callback",
  "/_agent-native/google/auth-url",
  "/_agent-native/google/callback",
  "/_agent-native/identity",
] as const;

/** Normalizes a pathname so encoded/repeated/trailing slashes cannot bypass route guards. */
export function normalizedPath(pathname: string): string {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Compare malformed escape sequences as sent.
  }
  return decoded
    .toLowerCase()
    .replace(/\/{2,}/g, "/")
    .replace(/\/+$/, "");
}

function isUnder(path: string, mount: string): boolean {
  return path === mount || path.startsWith(`${mount}/`);
}

export function matchMount<T extends string>(
  pathname: string,
  mounts: readonly T[],
): T | null {
  const norm = normalizedPath(pathname);
  return mounts.find((m) => isUnder(pathname, m) || isUnder(norm, m)) ?? null;
}
