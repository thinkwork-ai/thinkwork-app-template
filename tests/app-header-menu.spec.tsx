// @vitest-environment happy-dom
/** The app menu shows every app Studio lists, where a person can see it and choose it. */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { HeaderClient } from "../app/components/shell/app-header-client";
import { AppHeader } from "../app/components/shell/AppHeader";

const names = ["Credit Manager", "CRM", "Customer Launch", "EPS Dock"];
const url = (name: string) =>
  `https://${name.toLowerCase().replace(" ", "-")}.example.test/`;

function client(): HeaderClient {
  return {
    load: vi.fn(),
    savePins: vi.fn(async (pins: readonly string[]) => [...pins]),
    recordVisit: vi.fn(async () => undefined),
  };
}

async function openMenu(pins: string[] = []) {
  const navigate = vi.fn();
  render(
    <AppHeader
      data={{
        person: { email: "ada@example.test", name: "Ada" },
        org: { name: "Example" },
        apps: names.map((name) => ({
          ref: `app:${name}`,
          kind: "app",
          name,
          url: url(name),
          lastOpenedAt: null,
        })),
        pins,
        current: "app:Credit Manager",
        environment: "Test",
      }}
      client={client()}
      navigate={navigate}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Switch app/ }));
  const list = await screen.findByRole("listbox", { name: "Your apps" });
  return { list, navigate };
}

/** The menu highlights its first match only for input that says it was typed. */
const type = (value: string) =>
  fireEvent.input(screen.getByRole("combobox", { name: "Search apps" }), {
    target: { value },
    inputType: "insertText",
  });

const shown = () =>
  screen.getAllByRole("option").map((row) => row.getAttribute("aria-label"));

afterEach(cleanup);

// The list's own style hides it while it carries `data-empty`, whatever it holds.
it("opens with every app in view", async () => {
  const { list } = await openMenu();
  expect(list.hasAttribute("data-empty")).toBe(false);
  expect(shown()).toEqual(names);
});

it("keeps the matches in view while searching, and hides the list when nothing matches", async () => {
  const { list } = await openMenu(["app:EPS Dock"]);

  type("cr");
  await waitFor(() => expect(shown()).toEqual(["Credit Manager", "CRM"]));
  expect(list.hasAttribute("data-empty")).toBe(false);

  type("zzz");
  await screen.findByText("No matching apps");
  expect(list.hasAttribute("data-empty")).toBe(true);
});

it("goes to the app that is chosen", async () => {
  const { navigate } = await openMenu();
  fireEvent.click(screen.getByRole("option", { name: "EPS Dock" }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith(url("EPS Dock")));
});

it("goes to the first match when Enter follows a search", async () => {
  const { navigate } = await openMenu();
  type("launch");
  await waitFor(() =>
    expect(screen.getByRole("option").hasAttribute("data-highlighted")).toBe(
      true,
    ),
  );
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search apps" }), {
    key: "Enter",
  });
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith(url("Customer Launch")),
  );
});
