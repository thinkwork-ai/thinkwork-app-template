import { closeDbExec, runMigrations, withMigrationRuntime } from "@agent-native/core/db";
import { loadEnv } from "@agent-native/core/scripts";
import { runFrameworkReleaseMigrations } from "@agent-native/core/server";

import migrate from "../server/db/migrations.js";

loadEnv();

async function main(): Promise<void> {
  await withMigrationRuntime(async () => {
    await runFrameworkReleaseMigrations(null);
    // Long-lived Fargate tasks also check `_chat_threads_migrations` at boot via
    // `createAgentChatPlugin`, whereas `app_<slug>_runtime` holds DML-only grants.
    await runMigrations(
      [
        {
          version: 1,
          name: "chat-threads-repair-legacy-message-counts",
          sql: {},
        },
      ],
      { table: "_chat_threads_migrations" },
    )(null);
    await migrate(null);
  });
}

try {
  await main();
} finally {
  await closeDbExec();
}
