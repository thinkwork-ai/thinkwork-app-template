// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SESSION_SECONDS_LEFT_HEADER } from "../../server/studio-auth/paths";
import { keepSignedIn } from "./keep-signed-in";

const HOUR = 3_600_000;
const MINUTE = 60_000;
/** When the browser's sign-in ends; null once nobody is signed in. */
let endsAt: number | null;
let studioAllows: boolean;
let online: boolean;
let failing: boolean;
let renewals: number[];
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  endsAt = HOUR;
  studioAllows = online = true;
  failing = false;
  renewals = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (!online) throw new TypeError("offline");
      if (failing) return new Response("", { status: 503 });
      if (url === "/_app-auth/start?return=%2F_agent-native%2Fping") {
        renewals.push(Date.now());
        if (studioAllows) endsAt = Date.now() + HOUR;
        return new Response();
      }
      // The real path helpers are used: any other address is not the session read.
      if (url !== "/_agent-native/auth/session")
        return new Response("", { status: 404 });
      if (endsAt === null || endsAt <= Date.now())
        return new Response("{}", { status: 401 });
      return new Response("{}", {
        headers: {
          [SESSION_SECONDS_LEFT_HEADER]: String((endsAt - Date.now()) / 1000),
        },
      });
    }),
  );
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it("renews with a third of the time left, again and again, so the sign-in never ends", async () => {
  stop = keepSignedIn();
  await after(39 * MINUTE);
  expect(renewals).toEqual([]);
  await after(8 * HOUR);
  expect(renewals.length).toBeGreaterThan(10);
  expect(renewals[0]).toBe(40 * MINUTE);
  expect(renewals[1]! - renewals[0]!).toBe(40 * MINUTE);
  expect(endsAt).toBeGreaterThan(Date.now());
});

it("leaves it to another tab that has already renewed", async () => {
  stop = keepSignedIn();
  await after(30 * MINUTE);
  endsAt = Date.now() + HOUR;
  await after(30 * MINUTE);
  expect(renewals).toEqual([]);
  await after(20 * MINUTE);
  expect(renewals).toHaveLength(1);
});

it("tries again after a lost connection, or a server that could not answer", async () => {
  failing = true;
  stop = keepSignedIn();
  await after(5 * MINUTE);
  failing = false;
  await after(30 * MINUTE);
  online = false;
  await after(10 * MINUTE);
  online = true;
  await after(2 * MINUTE);
  expect(renewals).toHaveLength(1);
});

it("stops once Studio lets the sign-in end", async () => {
  studioAllows = false;
  stop = keepSignedIn();
  await after(HOUR + 5 * MINUTE);
  const tried = renewals.length;
  expect(tried).toBeGreaterThan(1);
  await after(HOUR);
  expect(renewals).toHaveLength(tried);
});

it("does nothing where no sign-in ends, and nothing after it is stopped", async () => {
  vi.mocked(fetch).mockImplementation(async () => new Response("{}"));
  stop = keepSignedIn();
  await after(5 * HOUR);
  expect(fetch).toHaveBeenCalledTimes(1);
  stop();
  await after(5 * HOUR);
  expect(fetch).toHaveBeenCalledTimes(1);
});
