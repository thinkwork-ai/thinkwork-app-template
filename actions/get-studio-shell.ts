import { defineAction, fail } from "@agent-native/core/action";
import { z } from "zod";

import {
  studioAppId,
  studioAppName,
  studioEnvironment,
  studioFeedbackUrl,
  studioUrl,
} from "../server/studio-auth/config.js";
import { findLatestStudioAuthSessionForMember } from "../server/studio-auth/session-store.js";

/**
 * UI-only action that supplies the authenticated browser tab with the Studio shell metadata
 * and active OIDC ID token needed by `<AppHeader />` to query `${STUDIO_URL}/api/app-header`.
 */
export default defineAction({
  description:
    "Returns ThinkWork Studio shell configuration and the active member's Studio claims for the top AppHeader bar. UI only.",
  schema: z.object({}),
  http: { method: "GET" },
  readOnly: true,
  persistInBrowser: false,
  agentTool: false,
  toolCallable: false,
  mcpTool: false,
  needsApproval: false,
  allowPersistentApproval: false,
  run: async (_args, ctx) => {
    const email = ctx?.userEmail?.trim().toLowerCase();
    if (!email) {
      fail("Authentication required.", {
        errorCode: "UNAUTHENTICATED",
        statusCode: 401,
      });
    }

    const session = await findLatestStudioAuthSessionForMember(
      email,
      ctx?.orgId ?? null,
    );

    return {
      studioUrl: studioUrl(),
      appId: studioAppId() ?? "app-replace-me",
      appName: studioAppName(),
      environment: studioEnvironment(),
      feedbackUrl: studioFeedbackUrl(),
      idToken: session?.idToken || null,
      email,
      orgId: session?.orgId ?? ctx?.orgId ?? null,
      dataDomains: session?.dataDomains ?? [],
      geiSteward: session?.geiSteward ?? false,
    };
  },
});
