-- Foundation schema for ThinkWork standalone apps.
-- Every application table carries org_id NOT NULL and epoch-millisecond timestamps.

CREATE TABLE IF NOT EXISTS studio_auth_sessions (
  session_token_hash TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  member_email TEXT NOT NULL CHECK (member_email = lower(member_email)),
  data_domains TEXT NOT NULL DEFAULT '[]',
  gei_steward BOOLEAN NOT NULL DEFAULT FALSE,
  id_token TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS studio_auth_sessions_org_email_idx
  ON studio_auth_sessions (org_id, member_email);
CREATE INDEX IF NOT EXISTS studio_auth_sessions_expires_idx
  ON studio_auth_sessions (expires_at);

CREATE TABLE IF NOT EXISTS external_xrefs (
  xref_id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  local_id TEXT NOT NULL,
  source_system TEXT NOT NULL,
  external_id TEXT NOT NULL,
  sync_mode TEXT NOT NULL DEFAULT 'inbound'
    CHECK (sync_mode IN ('inbound', 'outbound', 'bidirectional')),
  external_updated_at BIGINT,
  payload_hash TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  CONSTRAINT external_xrefs_org_source_entity_external_uq
    UNIQUE (org_id, source_system, entity_type, external_id)
);
CREATE INDEX IF NOT EXISTS external_xrefs_org_local_idx
  ON external_xrefs (org_id, entity_type, local_id);
CREATE INDEX IF NOT EXISTS external_xrefs_org_source_idx
  ON external_xrefs (org_id, source_system, entity_type);
