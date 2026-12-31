import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./app"),
      "@shared": path.resolve(__dirname, "./shared"),
    },
  },
  test: {
    environment: "node",
    setupFiles: ["./tests/setup-pages.ts"],
    include: ["tests/**/*.spec.{ts,tsx}", "server/**/*.spec.ts", "app/**/*.spec.{ts,tsx}"],
    exclude: [
      "**/node_modules/**",
      "**/.git/**",
      "**/dist/**",
      "**/.output/**",
      "**/.react-router/**",
    ],
  },
});
