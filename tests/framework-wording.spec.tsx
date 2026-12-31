// @vitest-environment happy-dom
/** The framework's own screens are worded, never labelled with the name of a missing message. */
import {
  AgentNativeI18nProvider,
  SUPPORTED_LOCALES,
  useT,
} from "@agent-native/core/client/i18n";
import { toolkitMessagesForLocale } from "@agent-native/toolkit/app/i18n";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { i18nCatalog } from "../app/i18n";
import Root from "../app/root";
import SettingsRoute from "../app/routes/settings";

const providers = vi.hoisted(() => vi.fn((_props: object) => null));
vi.mock("@agent-native/toolkit/app/providers", () => ({
  AppProviders: providers,
}));

const settingsPage = vi.hoisted(() => vi.fn((_props: object) => null));
vi.mock("@agent-native/toolkit/app/settings", async (original) => ({
  ...(await original<object>()),
  SettingsTabsPage: settingsPage,
  useAgentSettingsTabs: () => [],
}));
vi.mock("@agent-native/core/client/hooks", async (original) => ({
  ...(await original<object>()),
  useActionQuery: () => ({ data: { appName: "Dock" } }),
}));

afterEach(cleanup);

type Messages = { [name: string]: string | Messages };

function byName(messages: Messages, prefix = ""): [string, string][] {
  return Object.entries(messages).flatMap(([name, value]) =>
    typeof value === "string"
      ? [[prefix + name, value] as [string, string]]
      : byName(value, `${prefix}${name}.`),
  );
}

const agentChat = (locale: string) =>
  toolkitMessagesForLocale(
    locale as Parameters<typeof toolkitMessagesForLocale>[0],
  ).agentChat;

function settingsLabels(initialLocale: string) {
  function Labels() {
    const t = useT();
    return (
      <>
        {["searchPlaceholder", "appFallbackName", "navLabel"].map((name) => (
          <p key={name}>{t(`agentChat.settingsShell.${name}`)}</p>
        ))}
      </>
    );
  }
  const { container } = render(
    <AgentNativeI18nProvider
      catalog={i18nCatalog}
      initialLocale={initialLocale}
      initialPreference={initialLocale}
      persistPreference={false}
    >
      <Labels />
    </AgentNativeI18nProvider>,
  );
  return () =>
    [...container.querySelectorAll("p")].map((label) => label.textContent);
}

it("words the Settings screen", () => {
  expect(settingsLabels("en-US")()).toEqual([
    "Search settings",
    "App",
    "Settings",
  ]);
});

it("fetches another language when it is used", async () => {
  const shell = (agentChat("es-ES") as Messages).settingsShell as Messages;
  const labels = settingsLabels("es-ES");
  await waitFor(() =>
    expect(labels()).toEqual([
      shell.searchPlaceholder,
      shell.appFallbackName,
      shell.navLabel,
    ]),
  );
  expect(shell.searchPlaceholder).not.toBe("Search settings");
});

it("has every message the framework ships, in every language it offers", async () => {
  expect(byName(agentChat("en-US") as Messages).length).toBeGreaterThan(2_000);
  expect(i18nCatalog.messages.agentChat).toEqual(agentChat("en-US"));
  for (const locale of SUPPORTED_LOCALES) {
    if (locale === "en-US") continue;
    const messages = await i18nCatalog.loadMessages!(locale);
    expect(messages?.agentChat, locale).toEqual(agentChat(locale));
  }
});

it("is what the app gives the framework", () => {
  render(<Root />);
  expect(providers.mock.calls[0]?.[0]).toMatchObject({
    i18n: { catalog: i18nCatalog },
  });
});

it("calls the app by its own name in Settings", () => {
  render(<SettingsRoute />);
  expect(settingsPage.mock.calls[0]?.[0]).toMatchObject({ appName: "Dock" });
});
