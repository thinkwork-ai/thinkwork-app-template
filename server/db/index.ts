import { createGetDb } from "@agent-native/core/db";
import { registerIdentityColumns } from "@agent-native/core/org";

import * as schema from "./schema.js";

export const getDb = createGetDb(schema);

/**
 * Every application column holding a member's email or user id must be declared here so
 * `agent-native doctor` and member offboarding pass cleanly.
 */
registerIdentityColumns([
  {
    table: "studio_auth_sessions",
    column: "member_email",
    emailChange: "rekey",
    offboard: "delete",
    reason:
      "Active Studio OIDC session claims for a signed-in member; removed immediately when the member is offboarded.",
  },
  {
    table: "studio_auth_sessions",
    column: "user_id",
    emailChange: "retain",
    offboard: "delete",
    reason:
      "Local Better Auth user id bound to a Studio OIDC session; removed immediately when the member is offboarded.",
  },
  {
    table: "studio_mobile_handoffs",
    column: "member_email",
    emailChange: "rekey",
    offboard: "delete",
    reason:
      "Short-lived Studio OIDC mobile handoff claims; removed immediately when the member is offboarded.",
  },
]);

export { schema };
