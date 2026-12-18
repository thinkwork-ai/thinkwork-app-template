/**
 * JIT provisioning of local Better Auth user/organization/membership rows and persistence of
 * verified Studio OIDC session claims in `studio_auth_sessions` and short-lived PKCE mobile
 * handoffs in `studio_mobile_handoffs`.
 */
import { createHash } from "node:crypto";

import { sql } from "@agent-native/core/db/schema";
import { invalidateMemberOrgCaches } from "@agent-native/core/org";
import { and, desc, eq, lt } from "drizzle-orm";

import { getDb } from "../db/index.js";
import { studioAuthSessions, studioMobileHandoffs } from "../db/schema.js";
import { uuidv7 } from "../lib/uuidv7.js";

export interface StudioAuthSessionRecord {
  sessionTokenHash: string;
  orgId: string;
  appId: string;
  userId: string;
  memberEmail: string;
  dataDomains: string[];
  geiSteward: boolean;
  idToken: string;
  expiresAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface StudioMobileHandoffRecord {
  handoffCodeHash: string;
  pkceChallenge: string;
  redirectUri: string;
  studioSubject: string;
  orgId: string;
  appId: string;
  memberEmail: string;
  memberName: string | null;
  dataDomains: string[];
  geiSteward: boolean;
  idToken: string;
  idTokenExpiresAt: number;
  expiresAt: number;
  createdAt: number;
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function hashHandoffCode(code: string): string {
  return createHash("sha256").update(code, "utf8").digest("hex");
}

function rowsOf(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
}

function parseDomainsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string" && v.length > 0)
      : [];
  } catch {
    return [];
  }
}

function toRecord(
  row: typeof studioAuthSessions.$inferSelect,
): StudioAuthSessionRecord {
  return {
    sessionTokenHash: row.sessionTokenHash,
    orgId: row.orgId,
    appId: row.appId,
    userId: row.userId,
    memberEmail: row.memberEmail,
    dataDomains: parseDomainsJson(row.dataDomains),
    geiSteward: row.geiSteward,
    idToken: row.idToken,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toMobileHandoffRecord(
  row: typeof studioMobileHandoffs.$inferSelect,
): StudioMobileHandoffRecord {
  return {
    handoffCodeHash: row.handoffCodeHash,
    pkceChallenge: row.pkceChallenge,
    redirectUri: row.redirectUri,
    studioSubject: row.studioSubject,
    orgId: row.orgId,
    appId: row.appId,
    memberEmail: row.memberEmail,
    memberName: row.memberName ?? null,
    dataDomains: parseDomainsJson(row.dataDomains),
    geiSteward: row.geiSteward,
    idToken: row.idToken,
    idTokenExpiresAt: row.idTokenExpiresAt,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

/**
 * Ensures the local Better Auth `organizations`, `"user"`, and `org_members` rows exist
 * for the Studio-authenticated member. Idempotent and safe under concurrent callbacks.
 */
export async function jitProvisionMember(input: {
  email: string;
  name: string | null;
  orgId: string;
  orgName?: string;
  nowMs?: number;
}): Promise<{ userId: string; orgId: string; email: string }> {
  const email = input.email.trim().toLowerCase();
  const displayName = input.name?.trim() || email.split("@")[0] || email;
  const orgId = input.orgId.trim();
  const orgName = input.orgName?.trim() || orgId;
  const now = input.nowMs ?? Date.now();
  const candidateUserId = uuidv7(now);
  const memberId = uuidv7(now);

  let resolvedUserId = candidateUserId;

  await getDb().transaction(async (tx) => {
    await tx.execute(
      sql`INSERT INTO organizations (id, name, created_by, created_at)
          VALUES (${orgId}, ${orgName}, ${email}, ${now})
          ON CONFLICT (id) DO NOTHING`,
    );

    const existing = rowsOf(
      await tx.execute(
        sql`SELECT id FROM "user" WHERE lower(email) = ${email} LIMIT 1`,
      ),
    );

    if (existing[0] && typeof existing[0].id === "string") {
      resolvedUserId = existing[0].id;
      await tx.execute(
        sql`UPDATE "user"
            SET name = COALESCE(${input.name}, name),
                email_verified = TRUE,
                updated_at = now()
            WHERE id = ${resolvedUserId}`,
      );
    } else {
      await tx.execute(
        sql`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
            VALUES (${candidateUserId}, ${displayName}, ${email}, TRUE, now(), now())`,
      );
      resolvedUserId = candidateUserId;
    }

    await tx.execute(
      sql`INSERT INTO org_members (id, org_id, email, role, joined_at)
          VALUES (${memberId}, ${orgId}, ${email}, 'member', ${now})
          ON CONFLICT (org_id, email) DO NOTHING`,
    );
  });

  invalidateMemberOrgCaches();
  return { userId: resolvedUserId, orgId, email };
}

/** Persists Studio OIDC claims + raw ID token bound to the hashed framework session token. */
export async function saveStudioAuthSession(input: {
  sessionToken: string;
  userId: string;
  orgId: string;
  appId: string;
  email: string;
  dataDomains: readonly string[];
  geiSteward: boolean;
  idToken: string;
  expiresAt: number;
  nowMs?: number;
}): Promise<StudioAuthSessionRecord> {
  const now = input.nowMs ?? Date.now();
  const sessionTokenHash = hashSessionToken(input.sessionToken);
  const memberEmail = input.email.trim().toLowerCase();
  const dataDomainsJson = JSON.stringify([...input.dataDomains]);

  const [row] = await getDb()
    .insert(studioAuthSessions)
    .values({
      sessionTokenHash,
      orgId: input.orgId,
      appId: input.appId,
      userId: input.userId,
      memberEmail,
      dataDomains: dataDomainsJson,
      geiSteward: input.geiSteward,
      idToken: input.idToken,
      expiresAt: input.expiresAt,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: studioAuthSessions.sessionTokenHash,
      set: {
        orgId: input.orgId,
        appId: input.appId,
        userId: input.userId,
        memberEmail,
        dataDomains: dataDomainsJson,
        geiSteward: input.geiSteward,
        idToken: input.idToken,
        expiresAt: input.expiresAt,
        updatedAt: now,
      },
    })
    .returning();

  if (!row) {
    throw new Error("Failed to save studio_auth_sessions row");
  }
  return toRecord(row);
}

/** Reads the Studio OIDC session bound to a framework session token. */
export async function findStudioAuthSessionByToken(
  sessionToken: string,
  nowMs = Date.now(),
): Promise<{ record: StudioAuthSessionRecord; expired: boolean } | null> {
  const hash = hashSessionToken(sessionToken);
  const [row] = await getDb()
    .select()
    .from(studioAuthSessions)
    .where(eq(studioAuthSessions.sessionTokenHash, hash))
    .limit(1);

  if (!row) return null;
  const record = toRecord(row);
  return { record, expired: record.expiresAt <= nowMs };
}

/** Reads the most recent active Studio OIDC session for an authenticated member. */
export async function findLatestStudioAuthSessionForMember(
  email: string,
  orgId?: string | null,
  nowMs = Date.now(),
): Promise<StudioAuthSessionRecord | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const condition = orgId
    ? and(
        eq(studioAuthSessions.memberEmail, normalizedEmail),
        eq(studioAuthSessions.orgId, orgId),
      )
    : eq(studioAuthSessions.memberEmail, normalizedEmail);

  const [row] = await getDb()
    .select()
    .from(studioAuthSessions)
    .where(condition)
    .orderBy(desc(studioAuthSessions.updatedAt))
    .limit(1);

  if (!row) return null;
  const record = toRecord(row);
  return record.expiresAt > nowMs ? record : null;
}

/** Deletes expired Studio OIDC session rows. */
export async function pruneExpiredStudioAuthSessions(
  nowMs = Date.now(),
): Promise<void> {
  await getDb()
    .delete(studioAuthSessions)
    .where(lt(studioAuthSessions.expiresAt, nowMs));
}

/** Persists a single-use short-lived PKCE mobile handoff row keyed by SHA-256 of the code. */
export async function saveStudioMobileHandoff(input: {
  handoffCode: string;
  pkceChallenge: string;
  redirectUri: string;
  studioSubject: string;
  orgId: string;
  appId: string;
  email: string;
  name: string | null;
  dataDomains: readonly string[];
  geiSteward: boolean;
  idToken: string;
  idTokenExpiresAt: number;
  expiresAt: number;
  nowMs?: number;
}): Promise<StudioMobileHandoffRecord> {
  const now = input.nowMs ?? Date.now();
  const handoffCodeHash = hashHandoffCode(input.handoffCode);
  const memberEmail = input.email.trim().toLowerCase();
  const dataDomainsJson = JSON.stringify([...input.dataDomains]);

  const [row] = await getDb()
    .insert(studioMobileHandoffs)
    .values({
      handoffCodeHash,
      pkceChallenge: input.pkceChallenge,
      redirectUri: input.redirectUri,
      studioSubject: input.studioSubject,
      orgId: input.orgId,
      appId: input.appId,
      memberEmail,
      memberName: input.name,
      dataDomains: dataDomainsJson,
      geiSteward: input.geiSteward,
      idToken: input.idToken,
      idTokenExpiresAt: input.idTokenExpiresAt,
      expiresAt: input.expiresAt,
      createdAt: now,
    })
    .returning();

  if (!row) {
    throw new Error("Failed to save studio_mobile_handoffs row");
  }
  return toMobileHandoffRecord(row);
}

/** Atomically consumes (DELETE ... RETURNING *) a single-use mobile handoff row by raw code. */
export async function consumeStudioMobileHandoff(
  handoffCode: string,
): Promise<StudioMobileHandoffRecord | null> {
  const handoffCodeHash = hashHandoffCode(handoffCode);
  const [row] = await getDb()
    .delete(studioMobileHandoffs)
    .where(eq(studioMobileHandoffs.handoffCodeHash, handoffCodeHash))
    .returning();

  return row ? toMobileHandoffRecord(row) : null;
}

/** Deletes expired mobile handoff rows. */
export async function pruneExpiredStudioMobileHandoffs(
  nowMs = Date.now(),
): Promise<void> {
  await getDb()
    .delete(studioMobileHandoffs)
    .where(lt(studioMobileHandoffs.expiresAt, nowMs));
}
