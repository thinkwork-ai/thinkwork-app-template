// @vitest-environment happy-dom
/** The pages before the app opens: in the app's colors, saying what is happening, asking last. */
import { readFileSync } from "node:fs";

import { SESSION_NAVIGATION_FLAG } from "@agent-native/core/shared/ssr-session-bootstrap";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { signInMessagePage, signInPage } from "../server/studio-auth/pages.js";

const flags = window as unknown as Record<string, unknown>;

/** Opens the sign-in page at `path` and runs its own script, as a browser does. */
function open(path: string) {
  const html = signInPage("Tea & Crumpets");
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const script = [...parsed.body.querySelectorAll("script")].at(-1)!;
  document.body.innerHTML = parsed.body.innerHTML;
  const url = new URL(path, "https://app.example.test");
  const replace = vi.fn();
  new Function("location", script.textContent!)({
    pathname: url.pathname,
    search: url.search,
    replace,
  });
  const byId = (id: string) => document.getElementById(id)!;
  return {
    replace,
    waiting: () => !byId("tw-wait").hidden,
    asking: () => !byId("tw-ask").hidden,
    text: () => byId("tw-wait").textContent,
    note: () => byId("tw-note").textContent,
    button: () => byId("tw-sign-in").getAttribute("href"),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  delete flags[SESSION_NAVIGATION_FLAG];
});

it("goes to Studio at once and says so, with no button", () => {
  const page = open("/sign-in?c=abc");
  expect(page.replace.mock.calls).toEqual([
    ["/_app-auth/start?c=abc&return=%2Fhome"],
  ]);
  expect(page.waiting()).toBe(true);
  expect(page.asking()).toBe(false);
  expect(page.text()).toBe("Signing you in to Tea & Crumpets…");
});

it("leaves a signed-in person to the framework on the front address", () => {
  flags[SESSION_NAVIGATION_FLAG] = "/home";
  const page = open("/");
  expect(page.replace).not.toHaveBeenCalled();
  expect(page.waiting()).toBe(true);
  expect(page.asking()).toBe(false);
});

it("asks after signing out, and goes nowhere by itself", () => {
  const page = open("/sign-in?manual=1");
  vi.advanceTimersByTime(60_000);
  expect(page.replace).not.toHaveBeenCalled();
  expect(page.waiting()).toBe(false);
  expect(page.asking()).toBe(true);
  expect(page.button()).toBe("/_app-auth/start?return=%2Fhome");
  expect(page.note()).toBe(
    "Sign in with your ThinkWork Studio account to continue.",
  );
});

it("asks when Studio takes too long", () => {
  const page = open("/");
  vi.advanceTimersByTime(9_000);
  expect(page.asking()).toBe(false);
  vi.advanceTimersByTime(1_000);
  expect(page.waiting()).toBe(false);
  expect(page.asking()).toBe(true);
  expect(page.note()).toContain("longer than it should");
});

it("asks when the Back button brings the page back", () => {
  const page = open("/");
  const back = Object.assign(new Event("pageshow"), { persisted: true });
  window.dispatchEvent(back);
  expect(page.asking()).toBe(true);
});

it("shows what went wrong as text, never as markup", () => {
  const html = signInMessagePage("App", "<b>No</b>", "a < b", '/x?a="1"');
  const page = new DOMParser().parseFromString(html, "text/html");
  expect(page.querySelector("h1")!.textContent).toBe("<b>No</b>");
  expect(page.querySelector("main p")!.textContent).toBe("a < b");
  expect(page.querySelector("a.button")!.getAttribute("href")).toBe('/x?a="1"');
});

/** Each token of the block that `selector` opens. */
function tokens(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(`${selector}{`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const block = css.slice(start, css.indexOf("}", start));
  return new Map(
    [...block.matchAll(/--([a-z-]+):\s*([^;}]+)/g)].map((m) => [m[1]!, m[2]!]),
  );
}

it.each([
  [":root", ":root:root"],
  [":root.dark", ":root:root.dark"],
])("%s has the app's own colors", (here, there) => {
  const own = tokens(signInPage("App"), here);
  const app = tokens(
    readFileSync("app/global.css", "utf8").replaceAll(" {", "{"),
    there,
  );
  expect(own.size).toBe(8);
  for (const [name, value] of own)
    expect([name, value]).toEqual([name, app.get(name)]);
});
