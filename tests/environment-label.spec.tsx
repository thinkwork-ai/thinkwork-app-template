// @vitest-environment happy-dom
/** Test says so on every page; Production and Test must never look alike. */
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import { StudioAppHeader } from "../app/components/shell/StudioAppHeader";

const shell = vi.hoisted(() => ({ environment: "Test" }));
vi.mock("@agent-native/core/client/hooks", () => ({
  useSession: () => ({ session: null }),
  useActionQuery: () => ({
    data: {
      ...shell,
      studioUrl: "https://studio.example.test",
      idToken: "token",
      appId: "app-1",
      appName: "Orders",
      email: "ada@example.test",
      orgId: "org-1",
    },
  }),
}));
vi.mock("@agent-native/core/client/agent-chat", async (original) => ({
  ...(await original<object>()),
  AgentToggleButton: () => null,
}));
vi.mock("../app/components/shell/app-header-client", async (original) => ({
  ...(await original<object>()),
  createHeaderClient: () => ({
    load: async () => ({
      person: { email: "ada@example.test", name: "From Studio" },
      org: { name: "Example" },
      apps: [],
      pins: [],
      current: "app:app-1",
      environment: null,
    }),
  }),
}));

afterEach(cleanup);

it.each([
  ["Test", "Test"],
  ["Production", null],
])("on %s the header says %s", async (environment, badge) => {
  shell.environment = environment;
  render(
    <MemoryRouter>
      <StudioAppHeader />
    </MemoryRouter>,
  );
  await screen.findByText("From Studio");
  expect(
    document.querySelector('[data-slot="app-header-environment"]')
      ?.textContent ?? null,
  ).toBe(badge);
});
