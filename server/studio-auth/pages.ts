/**
 * The pages this app shows before it has opened: signing in, and a sign-in that did not work.
 *
 * They are plain documents, sent without the app's stylesheet, so they carry its colors themselves
 * (`app/global.css`) and take light or dark the way the app does. The app's front address (`/`)
 * always answers with the sign-in page, so a person who is signed in passes through it too.
 */
import { getThemeInitScript } from "@agent-native/core/client/theme";
import { SESSION_NAVIGATION_FLAG } from "@agent-native/core/shared/ssr-session-bootstrap";

import { APP_AUTH_LOCAL_DEV, APP_AUTH_START } from "./paths.js";

/** After this long on the way to Studio, the person gets a button instead. */
const SLOW_MS = 10_000;

const STYLE = `
:root{color-scheme:light;--background:0 0% 100%;--foreground:0 0% 3.922%;--card:0 0% 100%;--muted-foreground:0 0% 45.098%;--primary:0 0% 9.02%;--primary-foreground:0 0% 98.039%;--border:0 0% 89.804%;--ring:0 0% 63.137%}
:root.dark{color-scheme:dark;--background:240 3.448% 11.373%;--foreground:240 2.703% 92.745%;--card:240 3.896% 15.098%;--muted-foreground:240 3.261% 63.922%;--primary:240 2.703% 92.745%;--primary-foreground:240 3.448% 11.373%;--border:240 3.448% 22.745%;--ring:240 3.196% 57.059%}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:16px;background:hsl(var(--background));color:hsl(var(--foreground));font:14px/1.5 "Geist Variable","Geist",system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
main{width:100%;max-width:400px;padding:32px;background:hsl(var(--card));border:1px solid hsl(var(--border));border-radius:12px;text-align:center}
h1{margin:0 0 8px;font-size:20px;line-height:1.3;font-weight:600}
p{margin:0;color:hsl(var(--muted-foreground));text-wrap:balance}
.brand{margin-bottom:8px;font-size:12px;letter-spacing:.06em;text-transform:uppercase}
.button{display:flex;align-items:center;justify-content:center;width:100%;height:40px;margin-top:24px;border:0;border-radius:8px;background:hsl(var(--primary));color:hsl(var(--primary-foreground));font:inherit;font-weight:500;text-decoration:none;cursor:pointer}
.button:focus-visible{outline:2px solid hsl(var(--ring));outline-offset:2px}
.wait{display:flex;align-items:center;gap:10px;color:hsl(var(--muted-foreground));animation:appear .15s .15s both}
.wait i{width:16px;height:16px;border:2px solid hsl(var(--border));border-top-color:hsl(var(--foreground));border-radius:50%;animation:turn .8s linear infinite}
@keyframes appear{from{opacity:0}}
@keyframes turn{to{transform:rotate(1turn)}}
@media (prefers-reduced-motion:reduce){.wait i{animation-duration:3s}}
`;

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** A whole page. `title` is text; `body` is markup its caller has escaped. */
function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<script>${getThemeInitScript()}</script>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>`;
}

/**
 * Goes to Studio at once and says so. The button is for whoever that does not serve: someone who
 * just signed out (`?manual=1`), came back with the Back button, or has waited too long.
 */
export function signInPage(appName: string): string {
  const name = escapeHtml(appName);
  return page(
    `Sign in - ${appName}`,
    `<div class="wait" id="tw-wait" role="status"><i aria-hidden="true"></i>Signing you in to ${name}…</div>
<main id="tw-ask" hidden>
<p class="brand">ThinkWork</p>
<h1>${name}</h1>
<p id="tw-note">Sign in with your ThinkWork Studio account to continue.</p>
<a class="button" id="tw-sign-in" href="${APP_AUTH_START}">Sign in with ThinkWork</a>
</main>
<noscript><style>#tw-wait{display:none}#tw-ask{display:block!important}</style></noscript>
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
  document.getElementById("tw-sign-in").setAttribute("href", target);
  function ask(note) {
    document.getElementById("tw-wait").hidden = true;
    document.getElementById("tw-ask").hidden = false;
    if (note) document.getElementById("tw-note").textContent = note;
  }
  if (q.get("manual") === "1") return ask();
  addEventListener("pageshow", function (event) { if (event.persisted) ask(); });
  setTimeout(function () { ask("Signing in is taking longer than it should. Try again."); }, ${SLOW_MS});
  // On the front address, the framework is already taking a signed-in person into the app.
  if (!window[${JSON.stringify(SESSION_NAVIGATION_FLAG)}]) location.replace(target);
})();
</script>`,
  );
}

/** What went wrong with a sign-in, with a way to try again when there is one. */
export function signInMessagePage(
  appName: string,
  heading: string,
  message: string,
  retryHref?: string,
): string {
  const retry = retryHref
    ? `\n<a class="button" href="${escapeHtml(retryHref)}">Sign in with ThinkWork</a>`
    : "";
  return page(
    appName,
    `<main>
<h1>${escapeHtml(heading)}</h1>
<p>${escapeHtml(message)}</p>${retry}
</main>`,
  );
}

/** Development on this computer only, with no Studio to sign in to. */
export function localDevPage(appName: string): string {
  return page(
    `Local Dev Sign-In - ${appName}`,
    `<main>
<p class="brand">Local Dev Only (Offline Bypass)</p>
<h1>${escapeHtml(appName)}</h1>
<p><code>STUDIO_IDENTITY_ISSUER</code> is unset and <code>AGENT_NATIVE_LOCAL_DEV_BYPASS=1</code> is enabled. Continue with a local offline development session.</p>
<form method="post" action="${APP_AUTH_LOCAL_DEV}"><button class="button" type="submit">Continue as Local Developer</button></form>
</main>`,
  );
}

export function signInNotConfiguredPage(appName: string): string {
  return page(
    `Sign in not configured - ${appName}`,
    `<main>
<h1>ThinkWork Studio sign-in not configured</h1>
<p>Set <code>STUDIO_IDENTITY_ISSUER</code> and <code>STUDIO_APP_ID</code> to enable Sign in with ThinkWork, or set <code>AGENT_NATIVE_LOCAL_DEV_BYPASS=1</code> for offline local development.</p>
</main>`,
  );
}
