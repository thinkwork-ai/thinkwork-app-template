import { closeDbExec, getDbExec } from "@agent-native/core/db";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import migrate from "../server/db/migrations.js";
import {
  findLocalIdByExternalRef,
  listExternalXrefsForLocalEntity,
  upsertExternalXref,
} from "../server/db/xrefs.js";
import {
  isUuidV7,
  uuidv7,
  uuidv7TimestampMs,
} from "../server/lib/uuidv7.js";

describe("RFC 9562 UUIDv7", () => {
  it("generates valid, strictly monotonic UUIDv7 strings within the same millisecond", () => {
    const fixedNow = 1_760_000_000_123;
    const ids = Array.from({ length: 500 }, () => uuidv7(fixedNow));

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      expect(isUuidV7(id)).toBe(true);
      const ts = uuidv7TimestampMs(id);
      expect(ts).not.toBeNull();
      expect(ts!).toBeGreaterThanOrEqual(fixedNow);
      if (i > 0) {
        expect(id > ids[i - 1]!).toBe(true);
      }
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("rejects non-v7 UUIDs", () => {
    expect(isUuidV7("550e8400-e29b-41d4-a716-446655440000")).toBe(false);
    expect(uuidv7TimestampMs("not-a-uuid")).toBeNull();
  });
});

describe("external_xrefs ODS cross-references (PGlite)", () => {
  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", "pglite:memory");
    await migrate(null);
  });

  afterAll(async () => {
    await closeDbExec();
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    await getDbExec().execute({ sql: "DELETE FROM external_xrefs", args: [] });
  });

  it("upserts idempotently on (org_id, source_system, entity_type, external_id)", async () => {
    const localAccountId = uuidv7();
    const first = await upsertExternalXref({
      orgId: "org_acme",
      entityType: "account",
      localId: localAccountId,
      sourceSystem: "oracle_fusion",
      externalId: "FUS-ACC-1001",
      syncMode: "inbound",
      externalUpdatedAt: 1_760_000_000_000,
      payloadHash: "sha256:aaa",
      nowMs: 1_760_000_001_000,
    });

    expect(isUuidV7(first.xrefId)).toBe(true);
    expect(first.localId).toBe(localAccountId);

    // Re-syncing the same external record preserves xrefId & localId while updating metadata.
    const second = await upsertExternalXref({
      orgId: "org_acme",
      entityType: "account",
      localId: uuidv7(),
      sourceSystem: "oracle_fusion",
      externalId: "FUS-ACC-1001",
      syncMode: "bidirectional",
      externalUpdatedAt: 1_760_000_050_000,
      payloadHash: "sha256:bbb",
      nowMs: 1_760_000_060_000,
    });

    expect(second.xrefId).toBe(first.xrefId);
    expect(second.localId).toBe(localAccountId);
    expect(second.syncMode).toBe("bidirectional");
    expect(second.payloadHash).toBe("sha256:bbb");
    expect(second.externalUpdatedAt).toBe(1_760_000_050_000);

    const resolved = await findLocalIdByExternalRef({
      orgId: "org_acme",
      sourceSystem: "oracle_fusion",
      entityType: "account",
      externalId: "FUS-ACC-1001",
    });
    expect(resolved).toBe(localAccountId);

    // Different org with the same externalId is isolated.
    const otherOrgLocalId = uuidv7();
    const otherOrg = await upsertExternalXref({
      orgId: "org_beta",
      entityType: "account",
      localId: otherOrgLocalId,
      sourceSystem: "oracle_fusion",
      externalId: "FUS-ACC-1001",
    });
    expect(otherOrg.xrefId).not.toBe(first.xrefId);

    const xrefs = await listExternalXrefsForLocalEntity({
      orgId: "org_acme",
      entityType: "account",
      localId: localAccountId,
    });
    expect(xrefs).toHaveLength(1);
    expect(xrefs[0]?.externalId).toBe("FUS-ACC-1001");
  });
});
