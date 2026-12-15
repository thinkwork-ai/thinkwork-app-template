import { registerAuthPublicPaths } from "@agent-native/core/server";
import { createToolkitAuthPlugin } from "@agent-native/toolkit/app/auth/server";

import {
  isLocalDevBypassAllowed,
  studioAppName,
  studioIdentityIssuer,
} from "../studio-auth/config.js";
import {
  APP_AUTH_LOCAL_DEV,
  APP_AUTH_PUBLIC_PATHS,
  APP_AUTH_START,
} from "../studio-auth/paths.js";

registerAuthPublicPaths([...APP_AUTH_PUBLIC_PATHS]);

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function buildLoginHtml(): string {
  const appName = escapeHtml(studioAppName());

  if (studioIdentityIssuer()) {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in - ${appName}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#fafafa;color:#171717">
  <main style="max-width:400px;width:calc(100% - 32px);padding:32px;background:#fff;border:1px solid #e5e5e5;border-radius:12px;text-align:center">
    <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#737373">ThinkWork</p>
    <h1 style="margin:0 0 12px;font-size:20px;font-weight:600">${appName}</h1>
    <p style="margin:0 0 24px;font-size:14px;color:#525252;line-height:1.5">Sign in with your ThinkWork Studio account to continue.</p>
    <a id="tw-sign-in" href="${APP_AUTH_START}" style="display:inline-flex;align-items:center;justify-content:center;width:100%;height:40px;border-radius:8px;background:#171717;color:#fafafa;text-decoration:none;font-size:14px;font-weight:500">Sign in with ThinkWork</a>
  </main>
  <script>
    (function () {
      var p = location.pathname, s = location.search;
      var q = new URLSearchParams(s);
      var params = new URLSearchParams();
      var c = q.get("c");
      var ret = q.get("return") || (p !== "/" && p !== "/sign-in" && p !== "/_agent-native/sign-in" ? p + s : "/home");
      if (c) params.set("c", c);
      if (ret) params.set("return", ret);
      var target = "${APP_AUTH_START}?" + params.toString();
      var link = document.getElementById("tw-sign-in");
      if (link) link.setAttribute("href", target);
      if (q.get("manual") !== "1") location.replace(target);
    })();
  </script>
</body>
</html>`;
  }

  if (isLocalDevBypassAllowed()) {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Local Dev Sign-In - ${appName}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#fafafa;color:#171717">
  <main style="max-width:420px;width:calc(100% - 32px);padding:32px;background:#fff;border:1px solid #e5e5e5;border-radius:12px">
    <p style="margin:0 0 8px;font-size:12px;font-weight:600;color:#b45309;text-transform:uppercase">Local Dev Only (Offline Bypass)</p>
    <h1 style="margin:0 0 10px;font-size:20px;font-weight:600">${appName}</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#525252;line-height:1.5"><code>STUDIO_IDENTITY_ISSUER</code> is unset and <code>AGENT_NATIVE_LOCAL_DEV_BYPASS=1</code> is enabled. Continue with a local offline development session.</p>
    <form method="post" action="${APP_AUTH_LOCAL_DEV}">
      <button type="submit" style="width:100%;height:40px;border:0;border-radius:8px;background:#171717;color:#fafafa;font-size:14px;font-weight:500;cursor:pointer">Continue as Local Developer</button>
    </form>
  </main>
</body>
</html>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sign in not configured - ${appName}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#fafafa;color:#171717">
  <main style="max-width:440px;width:calc(100% - 32px);padding:32px;background:#fff;border:1px solid #e5e5e5;border-radius:12px">
    <h1 style="margin:0 0 10px;font-size:18px;font-weight:600">ThinkWork Studio sign-in not configured</h1>
    <p style="margin:0;font-size:14px;color:#525252;line-height:1.5">Set <code>STUDIO_IDENTITY_ISSUER</code> and <code>STUDIO_APP_ID</code> to enable Sign in with ThinkWork, or set <code>AGENT_NATIVE_LOCAL_DEV_BYPASS=1</code> for offline local development.</p>
  </main>
</body>
</html>`;
}

export default createToolkitAuthPlugin({
  workspaceAppPublicPaths: ["/"],
  publicPaths: [...APP_AUTH_PUBLIC_PATHS],
  rootAuth: true,
  marketing: false,
  loginHtml: buildLoginHtml(),
});
