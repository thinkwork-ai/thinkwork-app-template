-- Short-lived single-use PKCE S256 mobile auth handoffs for Studio OIDC relay.
-- Stores verified Studio identity claims until the mobile app redeems the code
-- with its PKCE code_verifier; local Better Auth sessions are minted only on exchange.

CREATE TABLE IF NOT EXISTS public.studio_mobile_handoffs (
  handoff_code_hash TEXT PRIMARY KEY,
  pkce_challenge TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  studio_subject TEXT NOT NULL,
  org_id TEXT NOT NULL,
  app_id TEXT NOT NULL,
  member_email TEXT NOT NULL CHECK (member_email = lower(member_email)),
  member_name TEXT,
  data_domains TEXT NOT NULL DEFAULT '[]',
  gei_steward BOOLEAN NOT NULL DEFAULT FALSE,
  id_token TEXT NOT NULL,
  id_token_expires_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS studio_mobile_handoffs_expires_idx
  ON public.studio_mobile_handoffs (expires_at);

DO '
DECLARE
  role_name text := current_database() || ''_runtime'';
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
    EXECUTE format(
      ''GRANT SELECT, INSERT, UPDATE, DELETE ON public.studio_mobile_handoffs TO %I'',
      role_name
    );
  END IF;
END
';
