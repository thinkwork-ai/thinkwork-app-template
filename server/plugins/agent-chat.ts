import { getOrgContext } from "@agent-native/core/org";
import {
  createAgentChatPlugin,
  loadActionsFromStaticRegistry,
} from "@agent-native/core/server";

import actionsRegistry from "../../.generated/actions-registry.js";
import { studioAppId, studioAppName } from "../studio-auth/config.js";

export default createAgentChatPlugin({
  appId: studioAppId() ?? "thinkwork-app",
  actions: loadActionsFromStaticRegistry(actionsRegistry),
  initialToolNames: ["get-app-health"],
  frameworkTools: {
    preset: "minimal",
    database: "off",
    audit: true,
    contextXray: true,
    userProfile: true,
    docs: true,
  },
  resolveOrgId: async (event) => (await getOrgContext(event)).orgId,
  systemPrompt: `You are the in-app AI assistant for ${studioAppName()}.

Use the application's declared actions as the single source of truth for reading and mutating domain data.
Respect organization boundaries and never invent data you have not observed through an action.`,
});
