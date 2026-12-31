import { getSession } from "@agent-native/core/server";
import {
  defineMiddleware,
  setResponseHeader,
  setResponseStatus,
} from "h3";

import { studioIdentityIssuer } from "../studio-auth/config.js";
import {
  APP_AUTH_START,
  normalizedPath,
  SESSION_SECONDS_LEFT_HEADER,
} from "../studio-auth/paths.js";
import { findStudioAuthSessionByToken } from "../studio-auth/session-store.js";

const BYPASS_PREFIXES = [
  "/_app-auth",
  "/_agent-native/ping",
  "/_agent-native/auth/logout",
  "/_agent-native/auth/ba/sign-out",
  "/assets",
  "/favicon",
  "/icon-",
  "/manifest.json",
] as const;

function shouldSkipExpiryCheck(pathname: string): boolean {
  const norm = normalizedPath(pathname);
  return BYPASS_PREFIXES.some(
    (prefix) => norm === prefix || norm.startsWith(`${prefix}/`),
  );
}

function isHtmlNavigation(event: {
  req: Request;
  url: URL;
}): boolean {
  if (event.req.method !== "GET") return false;
  const path = event.url.pathname;
  if (path.startsWith("/_agent-native/") || path.startsWith("/api/")) {
    return false;
  }
  const accept = event.req.headers.get("accept") ?? "";
  return accept.includes("text/html");
}

/**
 * Enforces Studio OIDC ID-token expiry on authenticated requests so live `app_access`
 * revocations take effect as soon as the Studio token expires.
 */
export default defineMiddleware(async (event, next) => {
  if (!studioIdentityIssuer()) return next();
  if (shouldSkipExpiryCheck(event.url.pathname)) return next();

  const session = await getSession(event).catch(() => null);
  if (!session?.token) return next();

  const studioSession = await findStudioAuthSessionByToken(
    String(session.token),
  ).catch(() => null);

  if (studioSession && !studioSession.expired) {
    // The open page renews in time (`app/lib/keep-signed-in.ts`).
    if (normalizedPath(event.url.pathname) === "/_agent-native/auth/session")
      setResponseHeader(
        event,
        SESSION_SECONDS_LEFT_HEADER,
        String(Math.floor((studioSession.record.expiresAt - Date.now()) / 1000)),
      );
    return next();
  }

  const returnPath = `${event.url.pathname}${event.url.search}`;
  const startUrl = `${APP_AUTH_START}?${new URLSearchParams({
    return: returnPath,
  }).toString()}`;

  if (isHtmlNavigation(event)) {
    setResponseStatus(event, 302);
    setResponseHeader(event, "location", startUrl);
    setResponseHeader(event, "cache-control", "no-store");
    return "";
  }

  setResponseStatus(event, 401);
  setResponseHeader(event, "cache-control", "no-store");
  return {
    error: "studio_session_expired",
    redirectTo: startUrl,
  };
});
