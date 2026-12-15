/**
 * Idempotent cross-reference helpers for `external_xrefs`.
 * Enables deterministic inbound sync (for example ERP/CRM -> this app) and outbound
 * ODS / GEI (`ods.entity_xref`) extraction using RFC 9562 UUIDv7 keys.
 */
import { and, eq, sql } from "drizzle-orm";

import { uuidv7 } from "../lib/uuidv7.js";
import { getDb } from "./index.js";
import { externalXrefs, type SyncMode } from "./schema.js";

export interface UpsertExternalXrefInput {
  orgId: string;
  entityType: string;
  localId: string;
  sourceSystem: string;
  externalId: string;
  syncMode?: SyncMode;
  externalUpdatedAt?: number | null;
  payloadHash?: string | null;
  nowMs?: number;
}

export interface ExternalXrefRecord {
  xrefId: string;
  orgId: string;
  entityType: string;
  localId: string;
  sourceSystem: string;
  externalId: string;
  syncMode: SyncMode;
  externalUpdatedAt: number | null;
  payloadHash: string | null;
  createdAt: number;
  updatedAt: number;
}

/**
 * Inserts or updates an external cross-reference keyed by `(org_id, source_system, entity_type, external_id)`.
 * On conflict, preserves the original `xref_id` and `local_id` while updating sync metadata.
 */
export async function upsertExternalXref(
  input: UpsertExternalXrefInput,
): Promise<ExternalXrefRecord> {
  const now = input.nowMs ?? Date.now();
  const syncMode: SyncMode = input.syncMode ?? "inbound";
  const candidateXrefId = uuidv7(now);

  const [row] = await getDb()
    .insert(externalXrefs)
    .values({
      xrefId: candidateXrefId,
      orgId: input.orgId,
      entityType: input.entityType,
      localId: input.localId,
      sourceSystem: input.sourceSystem,
      externalId: input.externalId,
      syncMode,
      externalUpdatedAt: input.externalUpdatedAt ?? null,
      payloadHash: input.payloadHash ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        externalXrefs.orgId,
        externalXrefs.sourceSystem,
        externalXrefs.entityType,
        externalXrefs.externalId,
      ],
      set: {
        syncMode: sql`excluded.sync_mode`,
        externalUpdatedAt: sql`excluded.external_updated_at`,
        payloadHash: sql`excluded.payload_hash`,
        updatedAt: sql`excluded.updated_at`,
      },
    })
    .returning();

  if (!row) {
    throw new Error("Failed to upsert external_xrefs row");
  }

  return {
    xrefId: row.xrefId,
    orgId: row.orgId,
    entityType: row.entityType,
    localId: row.localId,
    sourceSystem: row.sourceSystem,
    externalId: row.externalId,
    syncMode: row.syncMode as SyncMode,
    externalUpdatedAt: row.externalUpdatedAt ?? null,
    payloadHash: row.payloadHash ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Finds the mapped local entity id for a given external identity within an org. */
export async function findLocalIdByExternalRef(input: {
  orgId: string;
  sourceSystem: string;
  entityType: string;
  externalId: string;
}): Promise<string | null> {
  const [row] = await getDb()
    .select({ localId: externalXrefs.localId })
    .from(externalXrefs)
    .where(
      and(
        eq(externalXrefs.orgId, input.orgId),
        eq(externalXrefs.sourceSystem, input.sourceSystem),
        eq(externalXrefs.entityType, input.entityType),
        eq(externalXrefs.externalId, input.externalId),
      ),
    )
    .limit(1);

  return row?.localId ?? null;
}

/** Lists all external cross-references linked to a local entity within an org. */
export async function listExternalXrefsForLocalEntity(input: {
  orgId: string;
  entityType: string;
  localId: string;
}): Promise<ExternalXrefRecord[]> {
  const rows = await getDb()
    .select()
    .from(externalXrefs)
    .where(
      and(
        eq(externalXrefs.orgId, input.orgId),
        eq(externalXrefs.entityType, input.entityType),
        eq(externalXrefs.localId, input.localId),
      ),
    );

  return rows.map((row) => ({
    xrefId: row.xrefId,
    orgId: row.orgId,
    entityType: row.entityType,
    localId: row.localId,
    sourceSystem: row.sourceSystem,
    externalId: row.externalId,
    syncMode: row.syncMode as SyncMode,
    externalUpdatedAt: row.externalUpdatedAt ?? null,
    payloadHash: row.payloadHash ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}
