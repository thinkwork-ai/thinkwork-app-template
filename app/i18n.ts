/**
 * The wording of the framework's own screens: Settings, the assistant, sharing and their errors.
 *
 * Without this catalog the framework has no words for them and shows the name of each label instead,
 * such as "Search placeholder" or "App fallback name". The toolkit's `createToolkitI18nCatalog` does
 * the same job but puts all eleven languages in the first download, about 1.7 MB; here English comes
 * with the page and another language is fetched when it is used.
 */
import {
  createAgentNativeI18nCatalog,
  type AgentNativeI18nLocaleLoader,
  type LocaleMessages,
} from "@agent-native/core/client/i18n";
import enUS from "@agent-native/toolkit/app/i18n/catalogs/en-US";

type FlatMessages = Record<string, string>;

/** The toolkit lists its wording by dotted name (`settingsShell.navLabel`); the runtime reads a tree. */
function agentChatMessages(flat: FlatMessages): LocaleMessages {
  const agentChat: LocaleMessages = {};
  for (const [name, message] of Object.entries(flat)) {
    const parts = name.split(".");
    const last = parts.pop()!;
    let branch = agentChat;
    for (const part of parts) {
      if (typeof branch[part] !== "object") branch[part] = {};
      branch = branch[part] as LocaleMessages;
    }
    branch[last] = message;
  }
  return { agentChat };
}

const language =
  (load: () => Promise<{ default: FlatMessages }>): AgentNativeI18nLocaleLoader =>
  async () =>
    agentChatMessages((await load()).default);

export const i18nCatalog = createAgentNativeI18nCatalog({
  messages: agentChatMessages(enUS),
  localeLoaders: {
    "zh-CN": language(() => import("@agent-native/toolkit/app/i18n/catalogs/zh-CN")),
    "zh-TW": language(() => import("@agent-native/toolkit/app/i18n/catalogs/zh-TW")),
    "es-ES": language(() => import("@agent-native/toolkit/app/i18n/catalogs/es-ES")),
    "fr-FR": language(() => import("@agent-native/toolkit/app/i18n/catalogs/fr-FR")),
    "de-DE": language(() => import("@agent-native/toolkit/app/i18n/catalogs/de-DE")),
    "ja-JP": language(() => import("@agent-native/toolkit/app/i18n/catalogs/ja-JP")),
    "ko-KR": language(() => import("@agent-native/toolkit/app/i18n/catalogs/ko-KR")),
    "pt-BR": language(() => import("@agent-native/toolkit/app/i18n/catalogs/pt-BR")),
    "hi-IN": language(() => import("@agent-native/toolkit/app/i18n/catalogs/hi-IN")),
    "ar-SA": language(() => import("@agent-native/toolkit/app/i18n/catalogs/ar-SA")),
  },
});
