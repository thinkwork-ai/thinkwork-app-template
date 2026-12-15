import { describe, expect, it, vi } from "vitest";

import {
  createHeaderClient,
  HeaderClientError,
} from "../app/components/shell/app-header-client.js";
import {
  foldFor,
  MAX_PINS,
  type MenuApp,
  menuOrder,
  movePin,
  pinApp,
  searchApps,
  unpinApp,
} from "../app/components/shell/app-header-model.js";

const SAMPLE_APPS: MenuApp[] = [
  {
    ref: "app:crm",
    kind: "app",
    name: "ThinkWork CRM",
    url: "https://crm.thinkwork.ai",
    lastOpenedAt: 2000,
  },
  {
    ref: "factory",
    kind: "factory",
    name: "Studio",
    url: "https://factory.thinkwork.ai",
    lastOpenedAt: 5000,
  },
  {
    ref: "app:billing",
    kind: "app",
    name: "Billing",
    url: "https://billing.thinkwork.ai",
    lastOpenedAt: null,
  },
  {
    ref: "app:analytics",
    kind: "app",
    name: "Analytics",
    url: "https://analytics.thinkwork.ai",
    lastOpenedAt: null,
  },
];

describe("AppHeader model", () => {
  it("orders most recently opened apps first, then never-opened alphabetically", () => {
    expect(menuOrder(SAMPLE_APPS).map((a) => a.ref)).toEqual([
      "factory",
      "app:crm",
      "app:analytics",
      "app:billing",
    ]);
  });

  it("filters apps case-insensitively and preserves all on blank query", () => {
    expect(searchApps(SAMPLE_APPS, "   ")).toHaveLength(4);
    expect(searchApps(SAMPLE_APPS, "crm").map((a) => a.ref)).toEqual([
      "app:crm",
    ]);
    expect(searchApps(SAMPLE_APPS, "missing")).toEqual([]);
  });

  it("pins, unpins, reorders, and enforces MAX_PINS", () => {
    let pins = pinApp([], "factory");
    pins = pinApp(pins, "app:crm");
    pins = pinApp(pins, "factory"); // duplicate ignored
    expect(pins).toEqual(["factory", "app:crm"]);

    expect(movePin(pins, "app:crm", -1)).toEqual(["app:crm", "factory"]);
    expect(movePin(pins, "factory", -1)).toEqual(["factory", "app:crm"]); // clamped
    expect(movePin(pins, "app:crm", 1)).toEqual(["factory", "app:crm"]); // clamped
    expect(movePin(pins, "unknown", 1)).toEqual(["factory", "app:crm"]);

    expect(unpinApp(pins, "factory")).toEqual(["app:crm"]);

    const full = Array.from({ length: MAX_PINS }, (_, i) => `app:${i}`);
    expect(pinApp(full, "app:overflow")).toHaveLength(MAX_PINS);
  });

  it("computes responsive fold breakpoints", () => {
    expect(foldFor(900)).toBe("full");
    expect(foldFor(500)).toBe("compact");
    expect(foldFor(380)).toBe("narrow");
  });
});

describe("AppHeader client", () => {
  it("sends Bearer idToken with credentials: omit for cross-origin Studio requests", async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          person: { email: "dev@thinkwork.ai", name: "Dev" },
          org: { name: "Acme" },
          apps: SAMPLE_APPS,
          pins: ["factory"],
          current: "app:crm",
          environment: "Production",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const client = createHeaderClient({
      base: "https://factory.thinkwork.ai/",
      token: "oidc-id-token",
      fetch: mockFetch,
    });

    const data = await client.load({
      page: "https://crm.thinkwork.ai/accounts",
      current: "app:crm",
    });

    expect(data.environment).toBe("Production");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toContain("https://factory.thinkwork.ai/api/app-header?");
    expect(init.credentials).toBe("omit");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer oidc-id-token",
    );
  });

  it("throws HeaderClientError on HTTP failure", async () => {
    const client = createHeaderClient({
      base: "https://factory.thinkwork.ai",
      token: "expired",
      fetch: async () =>
        new Response(JSON.stringify({ error: "unauthorized" }), {
          status: 401,
        }),
    });

    await expect(
      client.load({ page: "https://crm.thinkwork.ai/" }),
    ).rejects.toThrowError(HeaderClientError);
  });
});
