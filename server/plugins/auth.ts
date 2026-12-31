import { registerAuthPublicPaths } from "@agent-native/core/server";
import { createToolkitAuthPlugin } from "@agent-native/toolkit/app/auth/server";

import {
  isLocalDevBypassAllowed,
  studioAppName,
  studioIdentityIssuer,
} from "../studio-auth/config.js";
import {
  localDevPage,
  signInNotConfiguredPage,
  signInPage,
} from "../studio-auth/pages.js";
import { APP_AUTH_PUBLIC_PATHS } from "../studio-auth/paths.js";

registerAuthPublicPaths([...APP_AUTH_PUBLIC_PATHS]);

function buildLoginHtml(): string {
  if (studioIdentityIssuer()) return signInPage(studioAppName());
  if (isLocalDevBypassAllowed()) return localDevPage(studioAppName());
  return signInNotConfiguredPage(studioAppName());
}

export default createToolkitAuthPlugin({
  workspaceAppPublicPaths: ["/"],
  publicPaths: [...APP_AUTH_PUBLIC_PATHS],
  rootAuth: true,
  marketing: false,
  loginHtml: buildLoginHtml(),
});
