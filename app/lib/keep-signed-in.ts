/**
 * Renews the Studio sign-in while the app is open.
 *
 * Studio signs a person in for a limited time, so that access taken away there soon ends here
 * (`server/middleware/02-studio-session-expiry.ts`). When that time runs out, the framework's
 * sign-in gate unmounts the app and goes through sign-in again, and whatever was typed is gone.
 * Going through the same sign-in in the background first gives a new session with the page left
 * alone. Studio still decides each time: once it refuses, nothing is renewed and the gate takes over.
 *
 * Timers do not run while a computer sleeps, so a sign-in that ends then is left to the gate.
 */
import { agentNativePath, appPath } from "@agent-native/core/client/api-path";
import { useEffect } from "react";

import {
  APP_AUTH_START,
  SESSION_SECONDS_LEFT_HEADER,
} from "../../server/studio-auth/paths";

const RETRY_MS = 60_000;

/** Milliseconds until this browser's sign-in ends, or null with none that ends. */
async function timeLeft(): Promise<number | null> {
  const response = await fetch(agentNativePath("/_agent-native/auth/session"), {
    cache: "no-store",
  });
  if (response.status === 401) return null;
  // A server that could not answer says nothing about the sign-in: ask again.
  if (!response.ok) throw new Error(`Session read: ${response.status}`);
  const seconds = Number(response.headers.get(SESSION_SECONDS_LEFT_HEADER));
  return seconds > 0 ? seconds * 1000 : null;
}

/** Goes through Studio's sign-in and back. The answer is opaque: only its cookie matters. */
async function renew(): Promise<void> {
  const back = encodeURIComponent(agentNativePath("/_agent-native/ping"));
  await fetch(`${appPath(APP_AUTH_START)}?return=${back}`, {
    mode: "no-cors",
    credentials: "include",
    cache: "no-store",
  });
}

/** Keeps the sign-in alive until the returned function is called. */
export function keepSignedIn(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const next = (run: () => Promise<void>, ms: number) => {
    if (stopped) return;
    timer = setTimeout(
      // Offline, or a failed read: ask again shortly.
      () => void run().catch(() => next(run, RETRY_MS)),
      ms,
    );
  };
  // Another tab may have renewed since `was` was read: the longer time left shows it.
  const check = (was: number) => async () => {
    const before = await timeLeft();
    if (before === null) return;
    if (before > was) return plan(before);
    await renew();
    const after = await timeLeft();
    if (after === null) return;
    if (after > before) plan(after);
    else next(check(before), RETRY_MS);
  };
  const plan = (left: number) =>
    next(check(left / 3 + RETRY_MS), (left * 2) / 3);
  next(async () => {
    const left = await timeLeft();
    if (left !== null) plan(left);
  }, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function KeepSignedIn() {
  useEffect(keepSignedIn, []);
  return null;
}
