import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { type MigrationEntry, runMigrations } from "@agent-native/core/db";
import { loadDrizzleMigrations } from "@agent-native/core/db/drizzle-migrations";

function resolveMigrationsFolder(): URL {
  const sibling = new URL("./migrations", import.meta.url);
  if (existsSync(sibling)) return sibling;
  return pathToFileURL(path.resolve(process.cwd(), "server/db/migrations"));
}

/** All SQL migrations under `server/db/migrations`, ordered by filename. */
export async function appMigrations(): Promise<MigrationEntry[]> {
  return loadDrizzleMigrations(resolveMigrationsFolder());
}

export default runMigrations(appMigrations, {
  table: "app_migrations",
});
