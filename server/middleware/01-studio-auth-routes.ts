import { defineMiddleware, setResponseStatus } from "h3";

import { studioIdentityIssuer } from "../studio-auth/config.js";
import {
  BLOCKED_LOCAL_AUTH_MOUNTS,
  matchMount,
} from "../studio-auth/paths.js";

/**
 * Blocks local password sign-up, login, magic-link, and stock social routes with 404 whenever
 * ThinkWork Studio OIDC (`STUDIO_IDENTITY_ISSUER`) is configured.
 */
export default defineMiddleware((event, next) => {
  if (!studioIdentityIssuer()) return next();
  const matched = matchMount(event.url.pathname, BLOCKED_LOCAL_AUTH_MOUNTS);
  if (!matched) return next();
  setResponseStatus(event, 404);
  return { error: "Not found" };
});
