// Register identity columns at boot before any member offboarding can execute.
import "../db/index.js";
import migrate from "../db/migrations.js";

export default async (...args: Parameters<typeof migrate>): Promise<void> => {
  await migrate(...args);
};
