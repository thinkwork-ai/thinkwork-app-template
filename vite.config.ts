import { fileURLToPath } from "node:url";

import { agentNative } from "@agent-native/core/vite";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

const FEEDBACK_FORM_OFF = {
  "import.meta.env.VITE_AGENT_NATIVE_FEEDBACK_URL": JSON.stringify("off"),
};

// Keep a single React instance in SSR bundles when Base UI imports use-sync-external-store.
const EXTERNAL_STORE_SHIM = fileURLToPath(
  new URL(
    "./external-store-shim.js",
    import.meta.resolve("@agent-native/core/vite"),
  ),
);
const EXTERNAL_STORE_SPECIFIERS = new Set([
  "use-sync-external-store",
  "use-sync-external-store/shim",
  "use-sync-external-store/shim/index.js",
  "use-sync-external-store/with-selector",
  "use-sync-external-store/with-selector.js",
  "use-sync-external-store/shim/with-selector",
  "use-sync-external-store/shim/with-selector.js",
]);
const SSR_EXTERNAL_STORE_SHIM = {
  name: "thinkwork:ssr-external-store-shim",
  apply: "build" as const,
  enforce: "pre" as const,
  resolveId(source: string, _importer: unknown, options?: { ssr?: boolean }) {
    return options?.ssr && EXTERNAL_STORE_SPECIFIERS.has(source)
      ? EXTERNAL_STORE_SHIM
      : null;
  },
};

const reactRouterPlugins = reactRouter as unknown as () => any[];
const agentNativePlugins = agentNative as unknown as (
  options?: Parameters<typeof agentNative>[0],
) => any[];

export default defineConfig({
  define: { ...FEEDBACK_FORM_OFF },
  optimizeDeps: {
    entries: [
      "app/entry.client.tsx",
      "app/root.tsx",
      "app/components/shell/AppShell.tsx",
      "app/routes/{_index,home}.tsx",
    ],
  },
  plugins: [
    SSR_EXTERNAL_STORE_SHIM,
    ...reactRouterPlugins(),
    ...agentNativePlugins({
      ssrStubs: ["shiki"],
    }),
  ],
});
