/**
 * Bundles `scripts/migrate-production.ts` into a self-contained ESM bundle for the slim AWS
 * release image (`Dockerfile`), alongside a 1-line `.ts` shim and a lightweight `node_modules/.bin/tsx`
 * launcher so `aws-agent-app.yaml`'s default `node_modules/.bin/tsx scripts/migrate-production.ts`
 * runs cleanly without shipping the workspace `node_modules` tree.
 */
import { access, chmod, copyFile, cp, mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const outRoot = here("../.aws-scripts");
const scriptsDir = `${outRoot}/scripts`;
const binDir = `${outRoot}/bin`;

await rm(outRoot, { recursive: true, force: true });
await mkdir(scriptsDir, { recursive: true });
await mkdir(binDir, { recursive: true });

const externalizeMissingOptionalPeers = {
  name: "externalize-missing-optional-peers",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, async (args) => {
      if (args.pluginData?.resolving) return null;
      if (args.path.startsWith("node:")) return { path: args.path, external: true };
      const resolved = await b.resolve(args.path, {
        resolveDir: args.resolveDir,
        kind: args.kind,
        pluginData: { resolving: true },
      });
      if (resolved.errors.length > 0) {
        return { path: args.path, external: true };
      }
      return null;
    });
  },
};

await build({
  entryPoints: [here("migrate-production.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  mainFields: ["module", "main"],
  plugins: [externalizeMissingOptionalPeers],
  external: [
    "@electric-sql/pglite",
    "better-sqlite3",
    "esbuild",
    "fsevents",
    "libsql",
    "mysql2",
    "playwright",
    "playwright-core",
  ],
  define: {
    __dirname: "import.meta.dirname",
    __filename: "import.meta.filename",
  },
  outdir: scriptsDir,
  outExtension: { ".js": ".mjs" },
  logLevel: "warning",
  banner: {
    js: 'import { createRequire as __bundleCreateRequire } from "node:module"; const require = __bundleCreateRequire(import.meta.url);',
  },
});

const wasmPath = here("../node_modules/libpg-query/wasm/libpg-query.wasm");
try {
  await access(wasmPath);
  await copyFile(wasmPath, `${scriptsDir}/libpg-query.wasm`);
} catch {
  // libpg-query is optional for standalone micro-apps.
}

await cp(here("../server/db/migrations"), `${scriptsDir}/migrations`, { recursive: true });
await writeFile(`${scriptsDir}/migrate-production.ts`, 'import "./migrate-production.mjs";\n');
await writeFile(`${binDir}/tsx`, '#!/bin/sh\nexec node "$@"\n');
await chmod(`${binDir}/tsx`, 0o755);
