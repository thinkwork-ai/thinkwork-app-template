import { generateKeyPairSync, type JsonWebKey, sign } from "node:crypto";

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
import { isLocalDevBypassAllowed } from "../server/studio-auth/config.js";
import {
  resolveReturnPath,
  sanitizeReturnPath,
} from "../server/studio-auth/flow.js";
import {
  findLatestStudioAuthSessionForMember,
  findStudioAuthSessionByToken,
  jitProvisionMember,
  saveStudioAuthSession,
} from "../server/studio-auth/session-store.js";
import {
  ACCESS_CLAIM,
  DATA_DOMAINS_CLAIM,
  GEI_STEWARD_CLAIM,
  verifyStudioIdToken,
} from "../server/studio-auth/verify.js";

const ISSUER = "https://auth.factory.thinkwork.ai";
const APP_ID = "app-thinkwork-crm";
const NONCE = "nonce-test-value-123";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const publicJwk: JsonWebKey = {
  ...(publicKey.export({ format: "jwk" }) as JsonWebKey),
  kid: "studio-key-1",
  alg: "RS256",
  use: "sig",
};

function mintRs256Jwt(
  payload: Record<string, unknown>,
  headerOverride: Record<string, unknown> = {},
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid: "studio-key-1", ...headerOverride }),
    "utf8",
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = sign("RSA-SHA256", Buffer.from(`${header}.${body}`, "ascii"), privateKey).toString(
    "base64url",
  );
  return `${header}.${body}.${sig}`;
}

const staticKeys = async () => [publicJwk];

describe("Studio OIDC RS256 verification", () => {
  const now = 1_760_000_000_000;
  const validPayload = {
    iss: ISSUER,
    sub: "usr_studio_001",
    aud: APP_ID,
    nonce: NONCE,
    exp: Math.floor((now + 300_000) / 1000),
    email: "Alice.Smith@ThinkWork.ai",
    email_verified: true,
    name: "Alice Smith",
    [ACCESS_CLAIM]: { app: APP_ID, org: "org_acme" },
    [DATA_DOMAINS_CLAIM]: ["crm", "billing", "crm"],
    [GEI_STEWARD_CLAIM]: true,
  };

  it("accepts a valid RS256 Studio ID token and extracts normalized claims", async () => {
    const token = mintRs256Jwt(validPayload);
    const verified = await verifyStudioIdToken(
      token,
      { issuer: ISSUER, appId: APP_ID, nonce: NONCE, now },
      staticKeys,
    );

    expect(verified).toEqual({
      sub: "usr_studio_001",
      email: "alice.smith@thinkwork.ai",
      name: "Alice Smith",
      orgId: "org_acme",
      appId: APP_ID,
      dataDomains: ["crm", "billing"],
      geiSteward: true,
      expMs: validPayload.exp * 1000,
      idToken: token,
    });
  });

  it("fails closed when https://thinkwork.ai/access names a different app", async () => {
    const token = mintRs256Jwt({
      ...validPayload,
      [ACCESS_CLAIM]: { app: "app-other", org: "org_acme" },
    });
    const verified = await verifyStudioIdToken(
      token,
      { issuer: ISSUER, appId: APP_ID, nonce: NONCE, now },
      staticKeys,
    );
    expect(verified).toBeNull();
  });

  it("fails closed when https://thinkwork.ai/access is missing org", async () => {
    const token = mintRs256Jwt({
      ...validPayload,
      [ACCESS_CLAIM]: { app: APP_ID, org: "" },
    });
    const verified = await verifyStudioIdToken(
      token,
      { issuer: ISSUER, appId: APP_ID, nonce: NONCE, now },
      staticKeys,
    );
    expect(verified).toBeNull();
  });

  it("fails closed on expired tokens", async () => {
    const token = mintRs256Jwt({
      ...validPayload,
      exp: Math.floor((now - 1_000) / 1000),
    });
    const verified = await verifyStudioIdToken(
      token,
      { issuer: ISSUER, appId: APP_ID, nonce: NONCE, now },
      staticKeys,
    );
    expect(verified).toBeNull();
  });

  it("fails closed on wrong audience, wrong nonce, non-RS256 alg, or tampered payload", async () => {
    const wrongAud = mintRs256Jwt({ ...validPayload, aud: "other-client" });
    const wrongNonce = mintRs256Jwt({ ...validPayload, nonce: "bad-nonce" });
    const wrongAlg = mintRs256Jwt(validPayload, { alg: "HS256" });
    const valid = mintRs256Jwt(validPayload);
    const [h, , s] = valid.split(".");
    const tamperedBody = Buffer.from(
      JSON.stringify({ ...validPayload, email: "attacker@evil.test" }),
      "utf8",
    ).toString("base64url");
    const tampered = `${h}.${tamperedBody}.${s}`;

    for (const candidate of [wrongAud, wrongNonce, wrongAlg, tampered]) {
      const result = await verifyStudioIdToken(
        candidate,
        { issuer: ISSUER, appId: APP_ID, nonce: NONCE, now },
        staticKeys,
      );
      expect(result).toBeNull();
    }
  });

  it("fails closed when JWKS retrieval throws", async () => {
    const token = mintRs256Jwt(validPayload);
    const result = await verifyStudioIdToken(
      token,
      { issuer: ISSUER, appId: APP_ID, nonce: NONCE, now },
      async () => {
        throw new Error("network down");
      },
    );
    expect(result).toBeNull();
  });
});

describe("Studio auth helpers", () => {
  it("sanitizes return paths against open redirects and auth loops", () => {
    expect(sanitizeReturnPath("/accounts/123?tab=activity")).toBe(
      "/accounts/123?tab=activity",
    );
    expect(sanitizeReturnPath("/home")).toBe("/home");
    expect(sanitizeReturnPath("/")).toBe("/home");
    expect(sanitizeReturnPath("/sign-in?c=abc")).toBe("/home");
    expect(sanitizeReturnPath("/_agent-native/sign-in")).toBe("/home");
    expect(sanitizeReturnPath("https://evil.example/phish")).toBe("/home");
    expect(sanitizeReturnPath("//evil.example")).toBe("/home");
    expect(sanitizeReturnPath("/\\evil.example")).toBe("/home");
    expect(sanitizeReturnPath("/_app-auth/start")).toBe("/home");
    expect(sanitizeReturnPath(undefined)).toBe("/home");
  });

  it("decodes framework ?c= base64url continuation tokens into safe in-app return paths", () => {
    const encoded = Buffer.from(
      encodeURIComponent("/settings?tab=agent"),
      "ascii",
    ).toString("base64url");
    expect(resolveReturnPath("/home", encoded)).toBe("/settings?tab=agent");

    const evil = Buffer.from(
      encodeURIComponent("https://evil.example/phish"),
      "ascii",
    ).toString("base64url");
    expect(resolveReturnPath("/deals", evil)).toBe("/deals");
  });

  it("disables local dev bypass in production or when Studio issuer is set", () => {
    expect(
      isLocalDevBypassAllowed({
        NODE_ENV: "production",
        AGENT_NATIVE_LOCAL_DEV_BYPASS: "1",
      }),
    ).toBe(false);
    expect(
      isLocalDevBypassAllowed({
        NODE_ENV: "development",
        STUDIO_IDENTITY_ISSUER: ISSUER,
        AGENT_NATIVE_LOCAL_DEV_BYPASS: "1",
      }),
    ).toBe(false);
    expect(
      isLocalDevBypassAllowed({
        NODE_ENV: "development",
        AGENT_NATIVE_LOCAL_DEV_BYPASS: "1",
      }),
    ).toBe(true);
  });
});

describe("JIT provisioning and studio_auth_sessions (PGlite)", () => {
  const exec = async (sqlText: string) =>
    (await getDbExec().execute({ sql: sqlText, args: [] })).rows as Record<
      string,
      unknown
    >[];

  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", "pglite:memory");
    await migrate(null);
    for (const stmt of [
      `CREATE TABLE IF NOT EXISTS organizations (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_by TEXT, created_at BIGINT)`,
      `CREATE TABLE IF NOT EXISTS "user" (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, email_verified BOOLEAN, created_at TIMESTAMP, updated_at TIMESTAMP)`,
      `CREATE TABLE IF NOT EXISTS org_members (id TEXT PRIMARY KEY, org_id TEXT, email TEXT, role TEXT, joined_at BIGINT, UNIQUE (org_id, email))`,
    ]) {
      await exec(stmt);
    }
  });

  afterAll(async () => {
    await closeDbExec();
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    for (const tbl of [
      "studio_auth_sessions",
      "org_members",
      `"user"`,
      "organizations",
    ]) {
      await exec(`DELETE FROM ${tbl}`);
    }
  });

  it("idempotently JIT-provisions org, user, and membership and tracks Studio session expiry", async () => {
    const first = await jitProvisionMember({
      email: "Alice@ThinkWork.ai",
      name: "Alice",
      orgId: "org_acme",
      nowMs: 1_760_000_000_000,
    });
    const second = await jitProvisionMember({
      email: "alice@thinkwork.ai",
      name: "Alice Updated",
      orgId: "org_acme",
      nowMs: 1_760_000_010_000,
    });

    expect(second.userId).toBe(first.userId);
    expect(await exec(`SELECT id FROM "user"`)).toHaveLength(1);
    expect(await exec(`SELECT org_id, email FROM org_members`)).toEqual([
      { org_id: "org_acme", email: "alice@thinkwork.ai" },
    ]);

    const exp = 1_760_000_300_000;
    await saveStudioAuthSession({
      sessionToken: "framework-session-secret-token",
      userId: first.userId,
      orgId: "org_acme",
      appId: APP_ID,
      email: "alice@thinkwork.ai",
      dataDomains: ["crm"],
      geiSteward: true,
      idToken: "signed.id.token",
      expiresAt: exp,
      nowMs: 1_760_000_000_000,
    });

    const active = await findStudioAuthSessionByToken(
      "framework-session-secret-token",
      exp - 1_000,
    );
    expect(active?.expired).toBe(false);
    expect(active?.record.dataDomains).toEqual(["crm"]);
    expect(active?.record.geiSteward).toBe(true);

    const expired = await findStudioAuthSessionByToken(
      "framework-session-secret-token",
      exp + 1_000,
    );
    expect(expired?.expired).toBe(true);

    const latestActive = await findLatestStudioAuthSessionForMember(
      "alice@thinkwork.ai",
      "org_acme",
      exp - 500,
    );
    expect(latestActive?.idToken).toBe("signed.id.token");

    const latestExpired = await findLatestStudioAuthSessionForMember(
      "alice@thinkwork.ai",
      "org_acme",
      exp + 500,
    );
    expect(latestExpired).toBeNull();
  });
});
