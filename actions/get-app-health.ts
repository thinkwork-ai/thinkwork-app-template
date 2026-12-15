import { defineAction } from "@agent-native/core/action";
import { getDbExec } from "@agent-native/core/db";
import { z } from "zod";

import { studioAppId, studioAppName } from "../server/studio-auth/config.js";

/**
 * Starter read-only action exposed to the UI, in-app agent, and external MCP clients.
 */
export default defineAction({
  description:
    "Checks application and database health and returns metadata about this ThinkWork app.",
  schema: z.object({}),
  http: { method: "GET" },
  readOnly: true,
  agentTool: true,
  mcpTool: true,
  needsApproval: false,
  allowPersistentApproval: false,
  run: async () => {
    let database = "ok";
    try {
      await getDbExec().execute({ sql: "SELECT 1 AS ok", args: [] });
    } catch {
      database = "unavailable";
    }
    return {
      ok: database === "ok",
      database,
      appId: studioAppId() ?? "app-replace-me",
      appName: studioAppName(),
      framework: "agent-native",
      frameworkVersion: "0.208.0",
      timestamp: new Date().toISOString(),
    };
  },
});
