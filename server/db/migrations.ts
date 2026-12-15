import { type MigrationEntry, runMigrations } from "@agent-native/core/db";
import { loadDrizzleMigrations } from "@agent-native/core/db/drizzle-migrations";

/** All SQL migrations under `./migrations`, ordered by filename. */
export async function appMigrations(): Promise<MigrationEntry[]> {
  return loadDrizzleMigrations(new URL("./migrations", import.meta.url));
}

export default runMigrations(appMigrations, {
  table: "app_migrations",
});
