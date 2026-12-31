/** The app menu offers the apps that carry this header, and loses nobody's other pins. */
import { expect, it, vi } from "vitest";

import type { HeaderClient } from "../app/components/shell/app-header-client.js";
import type { HeaderData } from "../app/components/shell/app-header-model.js";
import { menuClient, menuData } from "../app/components/shell/header-apps.js";

const STUDIO = "app:factory-1";

function data(pins: string[]): HeaderData {
  const app = (
    ref: string,
    name: string,
    kind: "app" | "factory" | "site" = "app",
  ) => ({
    ref,
    name,
    kind,
    url: "https://x.example.test/",
    lastOpenedAt: null,
  });
  return {
    person: { email: "ada@example.test", name: "Ada" },
    org: { name: "Example" },
    apps: [
      app("app:crm", "CRM"),
      app(STUDIO, "Factory", "factory"),
      app("app:eps", "EPS Dock"),
      app("site:1", "A Site", "site"),
    ],
    pins,
    current: "app:crm",
    environment: null,
  };
}

it("leaves out Studio itself, which has no header to switch back with", () => {
  const menu = menuData(data(["app:eps", STUDIO, "app:crm"]), null);
  expect(menu.apps.map((app) => app.name)).toEqual([
    "CRM",
    "EPS Dock",
    "A Site",
  ]);
  expect(menu.pins).toEqual(["app:eps", "app:crm"]);
});

it("opens each app in the environment the page is in", () => {
  const answer = data([]);
  const eps = answer.apps.find((app) => app.name === "EPS Dock")!;
  eps.url = "https://eps.example.test/start";
  eps.environments = [
    { name: "Production", origin: "https://eps.example.test" },
    { name: "Test", origin: "https://eps-test.example.test" },
  ];
  const urls = (environment: string | null) =>
    Object.fromEntries(
      menuData(answer, environment).apps.map((app) => [app.name, app.url]),
    );
  expect(urls("Test")["EPS Dock"]).toBe("https://eps-test.example.test/start");
  expect(urls(null)["EPS Dock"]).toBe("https://eps.example.test/start");
  // Studio deploys this one nowhere else.
  expect(urls("Test")["CRM"]).toBe("https://x.example.test/");
});

it("keeps the pins it does not show when it saves", async () => {
  const savePins = vi.fn(async (pins: readonly string[]) => [...pins]);
  const client: HeaderClient = {
    load: vi.fn(),
    savePins,
    recordVisit: vi.fn(),
  };
  const saved = await menuClient(
    client,
    data(["app:eps", STUDIO, "app:crm"]),
  ).savePins(["app:crm"]);
  expect(savePins).toHaveBeenCalledWith(["app:crm", STUDIO]);
  expect(saved).toEqual(["app:crm"]);
});
