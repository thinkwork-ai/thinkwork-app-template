/**
 * Application database tables.
 * SQL migrations under `./migrations` own DDL constraints; this file mirrors columns for Drizzle.
 * Every table carries `org_id NOT NULL` and uses BIGINT epoch-millisecond timestamps.
 */
import {
  bigint,
  boolean,
  index,
  table,
  text,
  uniqueIndex,
} from "@agent-native/core/db/schema";

export const SYNC_MODES = ["inbound", "outbound", "bidirectional"] as const;
export type SyncMode = (typeof SYNC_MODES)[number];

export const studioAuthSessions = table(
  "studio_auth_sessions",
  {
    sessionTokenHash: text("session_token_hash").primaryKey(),
    orgId: text("org_id").notNull(),
    appId: text("app_id").notNull(),
    userId: text("user_id").notNull(),
    memberEmail: text("member_email").notNull(),
    dataDomains: text("data_domains").notNull().default("[]"),
    geiSteward: boolean("gei_steward").notNull().default(false),
    idToken: text("id_token").notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("studio_auth_sessions_org_email_idx").on(t.orgId, t.memberEmail),
    index("studio_auth_sessions_expires_idx").on(t.expiresAt),
  ],
);

export const studioMobileHandoffs = table(
  "studio_mobile_handoffs",
  {
    handoffCodeHash: text("handoff_code_hash").primaryKey(),
    pkceChallenge: text("pkce_challenge").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    studioSubject: text("studio_subject").notNull(),
    orgId: text("org_id").notNull(),
    appId: text("app_id").notNull(),
    memberEmail: text("member_email").notNull(),
    memberName: text("member_name"),
    dataDomains: text("data_domains").notNull().default("[]"),
    geiSteward: boolean("gei_steward").notNull().default(false),
    idToken: text("id_token").notNull(),
    idTokenExpiresAt: bigint("id_token_expires_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("studio_mobile_handoffs_expires_idx").on(t.expiresAt)],
);

export const externalXrefs = table(
  "external_xrefs",
  {
    xrefId: text("xref_id").primaryKey(),
    orgId: text("org_id").notNull(),
    entityType: text("entity_type").notNull(),
    localId: text("local_id").notNull(),
    sourceSystem: text("source_system").notNull(),
    externalId: text("external_id").notNull(),
    syncMode: text("sync_mode").notNull().default("inbound"),
    externalUpdatedAt: bigint("external_updated_at", { mode: "number" }),
    payloadHash: text("payload_hash"),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("external_xrefs_org_source_entity_external_uq").on(
      t.orgId,
      t.sourceSystem,
      t.entityType,
      t.externalId,
    ),
    index("external_xrefs_org_local_idx").on(t.orgId, t.entityType, t.localId),
    index("external_xrefs_org_source_idx").on(
      t.orgId,
      t.sourceSystem,
      t.entityType,
    ),
  ],
);
