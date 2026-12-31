// @vitest-environment happy-dom
/** Settings offers Sign out, and it does not sign the person straight back in. */
import { getSettingsPages } from "@agent-native/toolkit/app/settings";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { SignOutPage } from "../app/components/SignOutPage";

const signOut = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@agent-native/core/client/sign-out", async (original) => ({
  ...(await original<object>()),
  signOut,
}));

afterEach(cleanup);

it("is a page of Settings, under Account", async () => {
  await import("../app/routes/settings");
  expect(
    getSettingsPages().find((page) => page.component === SignOutPage),
  ).toMatchObject({ group: "account", label: "Sign out" });
});

it("leaves for the sign-in page that waits to be asked", () => {
  render(<SignOutPage />);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(signOut).toHaveBeenCalledWith({ redirectTo: "/sign-in?manual=1" });
});
