import {
  createHash,
  generateKeyPairSync,
  type JsonWebKey,
  randomBytes,
  sign,
} from "node:crypto";

import { closeDbExec, getDbExec } from "@agent-native/core/db";
import { runFrameworkReleaseMigrations } from "@agent-native/core/server";
import { mockEvent } from "h3";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import migrate from "../server/db/migrations.js";
import studioSessionExpiry from "../server/middleware/02-studio-session-expiry.js";
import {
  isAllowedMobileRedirectUri,
  isLocalDevBypassAllowed,
  parseMobileRedirectUri,
  studioMobileRedirectUris,
} from "../server/studio-auth/config.js";
import {
  exchangeMobileStudioAuth,
  finishStudioAuth,
  resolveReturnPath,
  sanitizeReturnPath,
  startMobileStudioAuth,
} from "../server/studio-auth/flow.js";
import {
  APP_AUTH_MOBILE_EXCHANGE,
  APP_AUTH_MOBILE_START,
  APP_AUTH_PUBLIC_PATHS,
  SESSION_SECONDS_LEFT_HEADER,
} from "../server/studio-auth/paths.js";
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
const APP_ORIGIN = "https://app.example.org";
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

function sha256Base64Url(value: string): string {
  return createHash("sha256").update(value, "ascii").digest("base64url");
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

  it("exposes mobile auth paths publicly and enforces custom-scheme redirect URI allowlists", () => {
    expect(APP_AUTH_PUBLIC_PATHS).toContain(APP_AUTH_MOBILE_START);
    expect(APP_AUTH_PUBLIC_PATHS).toContain(APP_AUTH_MOBILE_EXCHANGE);

    // Fail-closed by default until STUDIO_MOBILE_REDIRECT_URIS is explicitly configured.
    expect(studioMobileRedirectUris({})).toEqual([]);
    expect(isAllowedMobileRedirectUri("myapp://auth", {})).toBe(false);
    expect(isAllowedMobileRedirectUri("thinkwork://auth", {})).toBe(false);
    expect(isAllowedMobileRedirectUri("https://app.example.org/auth", {})).toBe(false);

    for (const invalid of [
      "http://localhost/auth",
      "https://evil.example/auth",
      "javascript://alert(1)",
      "data://text/plain",
      "file:///etc/passwd",
      "about://blank",
      "blob://foo",
      "myapp://auth?foo=1",
      "myapp://auth?",
      "myapp://auth#frag",
      "myapp://user:pass@auth",
      "myapp://@auth",
      "myapp:///auth",
      "myapp:auth",
      "MYAPP://auth",
    ]) {
      expect(parseMobileRedirectUri(invalid)).toBeNull();
    }

    const customEnv = {
      STUDIO_MOBILE_REDIRECT_URIS:
        "myapp://auth/callback, https://evil.example/auth, mydriver://auth",
    };
    expect(studioMobileRedirectUris(customEnv)).toEqual([
      "myapp://auth/callback",
      "mydriver://auth",
    ]);
    expect(isAllowedMobileRedirectUri("myapp://auth/callback", customEnv)).toBe(true);
    expect(isAllowedMobileRedirectUri("mydriver://auth", customEnv)).toBe(true);
    expect(isAllowedMobileRedirectUri("otherapp://auth", customEnv)).toBe(false);
    expect(isAllowedMobileRedirectUri("thinkwork://auth", customEnv)).toBe(false);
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

describe("Mobile OIDC + PKCE relay (PGlite)", () => {
  const exec = async (sqlText: string, args: unknown[] = []) =>
    (await getDbExec().execute({ sql: sqlText, args })).rows as Record<
      string,
      unknown
    >[];

  const baseNow = 1_790_000_000_000;
  const originalFetch = globalThis.fetch;

  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", "pglite:memory");
    vi.stubEnv("BETTER_AUTH_URL", APP_ORIGIN);
    vi.stubEnv("BETTER_AUTH_SECRET", "mobile-auth-test-secret-0123456789abcdef");
    vi.stubEnv("STUDIO_IDENTITY_ISSUER", ISSUER);
    vi.stubEnv("STUDIO_APP_ID", APP_ID);
    vi.stubEnv("STUDIO_MOBILE_REDIRECT_URIS", "myapp://auth,mydriver://auth");
    await runFrameworkReleaseMigrations(null);
    await migrate(null);
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    await closeDbExec();
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    for (const tbl of [
      "studio_mobile_handoffs",
      "studio_auth_sessions",
      "sessions",
      `"session"`,
      "org_members",
      `"user"`,
      "organizations",
    ]) {
      await exec(`DELETE FROM ${tbl}`);
    }
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function stubStudioFetch(
    nonce: string,
    overrides: Record<string, unknown> = {},
  ): string {
    const idToken = mintRs256Jwt({
      iss: ISSUER,
      sub: "usr_mobile_001",
      aud: APP_ID,
      nonce,
      exp: Math.floor((baseNow + 3_600_000) / 1000),
      email: "Rep.Mobile@ThinkWork.ai",
      email_verified: true,
      name: "Mobile Rep",
      [ACCESS_CLAIM]: { app: APP_ID, org: "org_acme" },
      [DATA_DOMAINS_CLAIM]: ["crm", "sales"],
      [GEI_STEWARD_CLAIM]: false,
      ...overrides,
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === `${ISSUER}/api/auth/oauth2/token`) {
        const form = new URLSearchParams(String(init?.body ?? ""));
        expect(form.get("redirect_uri")).toBe(`${APP_ORIGIN}/_app-auth/callback`);
        expect(form.get("client_id")).toBe(APP_ID);
        return Response.json({ id_token: idToken });
      }
      if (url === `${ISSUER}/api/auth/jwks`) {
        return Response.json({ keys: [publicJwk] });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    return idToken;
  }

  function extractCookiePair(setCookies: string[]): string {
    expect(setCookies.length).toBeGreaterThan(0);
    return setCookies.map((c) => c.split(";")[0]!).join("; ");
  }

  async function startAndCallbackMobile(
    options: {
      redirectUri?: string;
      clientState?: string;
      nowMs?: number;
      tokenOverrides?: Record<string, unknown>;
    } = {},
  ) {
    const redirectUri = options.redirectUri ?? "myapp://auth";
    const clientState = options.clientState ?? "cs_mobile_state_0123456789";
    const nowMs = options.nowMs ?? baseNow;
    const verifier = randomBytes(32).toString("base64url");
    const challenge = sha256Base64Url(verifier);

    const startParams = new URLSearchParams({
      redirect_uri: redirectUri,
      code_challenge: challenge,
      code_challenge_method: "S256",
      client_state: clientState,
    });
    const startEvent = mockEvent(
      `${APP_ORIGIN}${APP_AUTH_MOBILE_START}?${startParams.toString()}`,
    );
    startMobileStudioAuth(startEvent, nowMs);
    expect(startEvent.res.status).toBe(302);
    expect(startEvent.res.headers.get("cache-control")).toBe("no-store");
    expect(startEvent.res.headers.get("referrer-policy")).toBe("no-referrer");

    const authorizeUrl = new URL(startEvent.res.headers.get("location")!);
    expect(authorizeUrl.origin).toBe(ISSUER);
    expect(authorizeUrl.pathname).toBe("/api/auth/oauth2/authorize");
    expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(
      `${APP_ORIGIN}/_app-auth/callback`,
    );
    expect(authorizeUrl.searchParams.get("client_id")).toBe(APP_ID);

    const setCookies = startEvent.res.headers.getSetCookie();
    expect(setCookies[0]).toContain("HttpOnly");
    expect(setCookies[0]).toContain("Path=/_app-auth");
    expect(setCookies[0]).toContain("Max-Age=600");
    const cookieHeader = extractCookiePair(setCookies);

    const state = authorizeUrl.searchParams.get("state")!;
    const nonce = authorizeUrl.searchParams.get("nonce")!;
    const idToken = stubStudioFetch(nonce, options.tokenOverrides);

    const callbackEvent = mockEvent(
      `${APP_ORIGIN}/_app-auth/callback?code=studio-oidc-code&state=${encodeURIComponent(state)}`,
      { headers: { cookie: cookieHeader } },
    );
    await finishStudioAuth(callbackEvent, nowMs);

    return {
      verifier,
      challenge,
      redirectUri,
      clientState,
      state,
      nonce,
      cookieHeader,
      idToken,
      startEvent,
      callbackEvent,
    };
  }

  it("validates mobile-start query parameters strictly", () => {
    const validChallenge = sha256Base64Url(randomBytes(32).toString("base64url"));
    const validClientState = "cs_valid_state_0123456789";

    // Invalid redirect_uri (including generic thinkwork://auth not in allowlist)
    for (const badRedirect of [
      "",
      "https://evil.example/auth",
      "evil://auth",
      "thinkwork://auth",
      "myapp://auth?extra=1",
      "javascript://alert(1)",
    ]) {
      const qs = new URLSearchParams({
        redirect_uri: badRedirect,
        code_challenge: validChallenge,
        client_state: validClientState,
      });
      const event = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_START}?${qs.toString()}`);
      const res = startMobileStudioAuth(event, baseNow);
      expect(event.res.status).toBe(400);
      expect(res).toEqual({ error: "invalid_redirect_uri" });
    }

    // Invalid code_challenge / code_challenge_method (must be exact 43-char SHA-256 base64url)
    const badChallengeCases: Record<string, string>[] = [
      {
        redirect_uri: "myapp://auth",
        code_challenge: "too-short",
        client_state: validClientState,
      },
      {
        redirect_uri: "myapp://auth",
        code_challenge: validChallenge.slice(0, 42),
        client_state: validClientState,
      },
      {
        redirect_uri: "myapp://auth",
        code_challenge: `${validChallenge}a`,
        client_state: validClientState,
      },
      {
        redirect_uri: "myapp://auth",
        code_challenge: validChallenge,
        code_challenge_method: "plain",
        client_state: validClientState,
      },
      {
        redirect_uri: "myapp://auth",
        code_challenge: `${validChallenge.slice(0, 42)}!`,
        client_state: validClientState,
      },
    ];
    for (const params of badChallengeCases) {
      const qs = new URLSearchParams(params);
      const event = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_START}?${qs.toString()}`);
      const res = startMobileStudioAuth(event, baseNow);
      expect(event.res.status).toBe(400);
      expect(res).toEqual({ error: "invalid_code_challenge" });
    }

    // Missing client_state is rejected
    const missingStateQs = new URLSearchParams({
      redirect_uri: "myapp://auth",
      code_challenge: validChallenge,
    });
    const missingStateEvent = mockEvent(
      `${APP_ORIGIN}${APP_AUTH_MOBILE_START}?${missingStateQs.toString()}`,
    );
    expect(startMobileStudioAuth(missingStateEvent, baseNow)).toEqual({
      error: "invalid_client_state",
    });
    expect(missingStateEvent.res.status).toBe(400);

    // Invalid or too-short (< 16 chars) client_state is rejected
    for (const badState of ["", "short_15_chars_", "bad state 01234567", "a".repeat(257)]) {
      const qs = new URLSearchParams({
        redirect_uri: "myapp://auth",
        code_challenge: validChallenge,
        client_state: badState,
      });
      const event = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_START}?${qs.toString()}`);
      const res = startMobileStudioAuth(event, baseNow);
      expect(event.res.status).toBe(400);
      expect(res).toEqual({ error: "invalid_client_state" });
    }
  });

  it("completes the full mobile relay + PKCE exchange and mints an active Studio session", async () => {
    const flow = await startAndCallbackMobile();
    expect(flow.callbackEvent.res.status).toBe(302);
    expect(flow.callbackEvent.res.headers.get("cache-control")).toBe("no-store");
    expect(flow.callbackEvent.res.headers.get("referrer-policy")).toBe("no-referrer");

    // No browser session cookies minted on mobile callback (only state cookie deletion).
    const callbackCookies = flow.callbackEvent.res.headers.getSetCookie();
    expect(callbackCookies.every((c) => c.includes("Max-Age=0"))).toBe(true);

    // Zero studio_auth_sessions rows until PKCE exchange succeeds.
    expect(await exec(`SELECT * FROM studio_auth_sessions`)).toHaveLength(0);
    expect(await exec(`SELECT * FROM studio_mobile_handoffs`)).toHaveLength(1);

    const mobileRedirect = new URL(flow.callbackEvent.res.headers.get("location")!);
    expect(`${mobileRedirect.protocol}//${mobileRedirect.host}`).toBe("myapp://auth");
    expect(mobileRedirect.searchParams.get("client_state")).toBe("cs_mobile_state_0123456789");
    const handoffCode = mobileRedirect.searchParams.get("code")!;
    expect(handoffCode.length).toBeGreaterThanOrEqual(40);

    // Exchange code + verifier -> 200 with real Better Auth token & Studio session
    const exchangeEvent = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_EXCHANGE}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: handoffCode,
        code_verifier: flow.verifier,
        redirect_uri: "myapp://auth",
      }),
    });
    const exchanged = (await exchangeMobileStudioAuth(
      exchangeEvent,
      baseNow + 5_000,
    )) as Record<string, unknown>;

    expect(exchangeEvent.res.status).toBe(200);
    expect(exchangeEvent.res.headers.get("cache-control")).toBe("no-store");
    expect(typeof exchanged.token).toBe("string");
    expect((exchanged.token as string).length).toBeGreaterThan(10);
    expect(exchanged.appId).toBe(APP_ID);
    expect(exchanged.orgId).toBe("org_acme");
    expect(exchanged.expiresAtMs).toBe(Math.floor((baseNow + 3_600_000) / 1000) * 1000);
    expect(exchanged.expiresAt).toBe(
      new Date(exchanged.expiresAtMs as number).toISOString(),
    );
    expect(exchanged.user).toEqual({
      id: expect.any(String),
      email: "rep.mobile@thinkwork.ai",
      name: "Mobile Rep",
    });

    // Handoff row was atomically consumed.
    expect(await exec(`SELECT * FROM studio_mobile_handoffs`)).toHaveLength(0);

    // Active Studio auth session is bound to the minted token.
    const active = await findStudioAuthSessionByToken(
      exchanged.token as string,
      baseNow + 10_000,
    );
    expect(active?.expired).toBe(false);
    expect(active?.record.orgId).toBe("org_acme");
    expect(active?.record.appId).toBe(APP_ID);
    expect(active?.record.memberEmail).toBe("rep.mobile@thinkwork.ai");
    expect(active?.record.dataDomains).toEqual(["crm", "sales"]);
    expect(active?.record.idToken).toBe(flow.idToken);

    // Single-use replay rejection
    const replayEvent = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_EXCHANGE}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: handoffCode,
        code_verifier: flow.verifier,
        redirect_uri: "myapp://auth",
      }),
    });
    const replayRes = await exchangeMobileStudioAuth(replayEvent, baseNow + 6_000);
    expect(replayEvent.res.status).toBe(400);
    expect(replayEvent.res.headers.get("cache-control")).toBe("no-store");
    expect(replayRes).toEqual({ error: "invalid_grant" });
    expect(await exec(`SELECT * FROM studio_auth_sessions`)).toHaveLength(1);
  });

  it("rejects wrong code_verifier and burns the handoff with zero sessions minted", async () => {
    const flow = await startAndCallbackMobile();
    const handoffCode = new URL(
      flow.callbackEvent.res.headers.get("location")!,
    ).searchParams.get("code")!;

    const badVerifierEvent = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_EXCHANGE}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: handoffCode,
        code_verifier: randomBytes(32).toString("base64url"),
        redirect_uri: "myapp://auth",
      }),
    });
    const badRes = await exchangeMobileStudioAuth(badVerifierEvent, baseNow + 1_000);
    expect(badVerifierEvent.res.status).toBe(400);
    expect(badVerifierEvent.res.headers.get("cache-control")).toBe("no-store");
    expect(badRes).toEqual({ error: "invalid_grant" });
    expect(await exec(`SELECT * FROM studio_auth_sessions`)).toHaveLength(0);
    expect(await exec(`SELECT * FROM studio_mobile_handoffs`)).toHaveLength(0);

    // Even the legitimate verifier can no longer redeem the burned code.
    const retryEvent = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_EXCHANGE}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: handoffCode,
        code_verifier: flow.verifier,
        redirect_uri: "myapp://auth",
      }),
    });
    expect(await exchangeMobileStudioAuth(retryEvent, baseNow + 2_000)).toEqual({
      error: "invalid_grant",
    });
    expect(await exec(`SELECT * FROM studio_auth_sessions`)).toHaveLength(0);
  });

  it("rejects mismatched or unlisted redirect_uri with zero sessions minted", async () => {
    const flow = await startAndCallbackMobile({ redirectUri: "myapp://auth" });
    const handoffCode = new URL(
      flow.callbackEvent.res.headers.get("location")!,
    ).searchParams.get("code")!;

    // Unlisted redirect_uri -> invalid_redirect_uri
    const unlistedEvent = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_EXCHANGE}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: handoffCode,
        code_verifier: flow.verifier,
        redirect_uri: "evil://auth",
      }),
    });
    expect(await exchangeMobileStudioAuth(unlistedEvent, baseNow + 1_000)).toEqual({
      error: "invalid_redirect_uri",
    });
    expect(unlistedEvent.res.status).toBe(400);
    expect(await exec(`SELECT * FROM studio_auth_sessions`)).toHaveLength(0);

    // Allowlisted but mismatched redirect_uri -> invalid_grant & consumes handoff
    const mismatchEvent = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_EXCHANGE}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: handoffCode,
        code_verifier: flow.verifier,
        redirect_uri: "mydriver://auth",
      }),
    });
    expect(await exchangeMobileStudioAuth(mismatchEvent, baseNow + 2_000)).toEqual({
      error: "invalid_grant",
    });
    expect(mismatchEvent.res.status).toBe(400);
    expect(await exec(`SELECT * FROM studio_auth_sessions`)).toHaveLength(0);
  });

  it("rejects expired handoffs after the 60-second TTL with zero sessions minted", async () => {
    const flow = await startAndCallbackMobile({ nowMs: baseNow });
    const handoffCode = new URL(
      flow.callbackEvent.res.headers.get("location")!,
    ).searchParams.get("code")!;

    const expiredEvent = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_EXCHANGE}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: handoffCode,
        code_verifier: flow.verifier,
        redirect_uri: "myapp://auth",
      }),
    });
    const res = await exchangeMobileStudioAuth(expiredEvent, baseNow + 60_000);
    expect(expiredEvent.res.status).toBe(400);
    expect(expiredEvent.res.headers.get("cache-control")).toBe("no-store");
    expect(res).toEqual({ error: "invalid_grant" });
    expect(await exec(`SELECT * FROM studio_auth_sessions`)).toHaveLength(0);
  });

  it("redirects back to the mobile scheme with error & client_state on OIDC errors or token rejection", async () => {
    const verifier = randomBytes(32).toString("base64url");
    const challenge = sha256Base64Url(verifier);
    const startParams = new URLSearchParams({
      redirect_uri: "mydriver://auth",
      code_challenge: challenge,
      client_state: "err_state_0123456789",
    });
    const startEvent = mockEvent(
      `${APP_ORIGIN}${APP_AUTH_MOBILE_START}?${startParams.toString()}`,
    );
    startMobileStudioAuth(startEvent, baseNow);
    const state = new URL(
      startEvent.res.headers.get("location")!,
    ).searchParams.get("state")!;
    const cookieHeader = extractCookiePair(startEvent.res.headers.getSetCookie());

    const errorCallback = mockEvent(
      `${APP_ORIGIN}/_app-auth/callback?error=access_denied&state=${encodeURIComponent(state)}`,
      { headers: { cookie: cookieHeader } },
    );
    await finishStudioAuth(errorCallback, baseNow + 1_000);
    expect(errorCallback.res.status).toBe(302);
    expect(errorCallback.res.headers.get("cache-control")).toBe("no-store");
    expect(errorCallback.res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(errorCallback.res.headers.get("location")).toBe(
      "mydriver://auth?error=access_denied&client_state=err_state_0123456789",
    );
    expect(await exec(`SELECT * FROM studio_mobile_handoffs`)).toHaveLength(0);
    expect(await exec(`SELECT * FROM studio_auth_sessions`)).toHaveLength(0);

    // Failed ID token verification (wrong app claim) also redirects with error
    const badTokenFlow = await startAndCallbackMobile({
      redirectUri: "myapp://auth",
      clientState: "bad_tok_0123456789",
      tokenOverrides: {
        [ACCESS_CLAIM]: { app: "wrong-app", org: "org_acme" },
      },
    });
    expect(badTokenFlow.callbackEvent.res.status).toBe(302);
    expect(badTokenFlow.callbackEvent.res.headers.get("location")).toBe(
      "myapp://auth?error=access_denied&client_state=bad_tok_0123456789",
    );
    expect(await exec(`SELECT * FROM studio_mobile_handoffs`)).toHaveLength(0);
    expect(await exec(`SELECT * FROM studio_auth_sessions`)).toHaveLength(0);
  });

  it("admits active mobile Studio session bearers through 02-studio-session-expiry and enforces expiry", async () => {
    const now = Date.now();
    const flow = await startAndCallbackMobile({
      nowMs: now,
      tokenOverrides: {
        exp: Math.floor((now + 3_600_000) / 1000),
      },
    });
    const handoffCode = new URL(
      flow.callbackEvent.res.headers.get("location")!,
    ).searchParams.get("code")!;

    const exchangeEvent = mockEvent(`${APP_ORIGIN}${APP_AUTH_MOBILE_EXCHANGE}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: handoffCode,
        code_verifier: flow.verifier,
        redirect_uri: "myapp://auth",
      }),
    });
    const exchanged = (await exchangeMobileStudioAuth(
      exchangeEvent,
      now + 1_000,
    )) as { token: string };
    expect(exchangeEvent.res.status).toBe(200);
    const mobileToken = exchanged.token;

    const runExpiryMiddleware = async (pathname: string, authorization: string) => {
      let reachedHandler = false;
      const event = mockEvent(`${APP_ORIGIN}${pathname}`, {
        method: "POST",
        headers: { authorization },
      });
      const result = await studioSessionExpiry(event, () => {
        reachedHandler = true;
        return { ok: true };
      });
      return { event, result, reachedHandler };
    };

    // 1. Active mobile Studio session bearer is admitted through 02-studio-session-expiry.
    const active = await runExpiryMiddleware(
      "/_agent-native/actions/example",
      `Bearer ${mobileToken}`,
    );
    expect(active.reachedHandler).toBe(true);
    expect(active.result).toEqual({ ok: true });
    expect(active.event.res.headers.has(SESSION_SECONDS_LEFT_HEADER)).toBe(false);

    // The session read alone says how long is left, for `app/lib/keep-signed-in.ts`.
    const read = await runExpiryMiddleware(
      "/_agent-native/auth/session",
      `Bearer ${mobileToken}`,
    );
    const left = Number(read.event.res.headers.get(SESSION_SECONDS_LEFT_HEADER));
    expect(left).toBeGreaterThan(3_500);
    expect(left).toBeLessThanOrEqual(3_600);

    // 2. Once studio_auth_sessions.expires_at is in the past, 02-studio-session-expiry returns 401.
    await exec(`UPDATE studio_auth_sessions SET expires_at = ?`, [now - 10_000]);
    const expired = await runExpiryMiddleware(
      "/_agent-native/actions/example",
      `Bearer ${mobileToken}`,
    );
    expect(expired.reachedHandler).toBe(false);
    expect(expired.event.res.status).toBe(401);
    expect(expired.result).toEqual({
      error: "studio_session_expired",
      redirectTo: expect.stringContaining("/_app-auth/start?"),
    });
  });
});
