import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("Nitro & React Router SSR route wiring", () => {
  it("mounts the Nitro catch-all H3 SSR handler at server/routes/[...page].get.ts", () => {
    const catchAll = path.join(rootDir, "server/routes/[...page].get.ts");
    expect(existsSync(catchAll)).toBe(true);
    const source = readFileSync(catchAll, "utf8");
    expect(source).toContain("createH3SSRHandler");
    expect(source).toContain("virtual:react-router/server-build");
  });

  it("defines app/routes/home.tsx and app/routes/_index.tsx for framework homePath (/home)", () => {
    expect(existsSync(path.join(rootDir, "app/routes/home.tsx"))).toBe(true);
    expect(existsSync(path.join(rootDir, "app/routes/_index.tsx"))).toBe(true);
    expect(existsSync(path.join(rootDir, "app/routes/settings.tsx"))).toBe(true);
    expect(existsSync(path.join(rootDir, "app/routes/agent.tsx"))).toBe(true);
    expect(existsSync(path.join(rootDir, "app/routes/database.tsx"))).toBe(true);
  });
});
