/**
 * RS256 OIDC ID token verifier for ThinkWork Studio (`STUDIO_IDENTITY_ISSUER`).
 *
 * Verifies:
 * 1. RS256 signature against `<issuer>/api/auth/jwks` (fail-closed on any other alg or fetch error).
 * 2. Standard OIDC claims: `iss`, `aud` (and `azp` for multi-audience), `nonce`, `exp`, `sub`, `email`, `email_verified`.
 * 3. ThinkWork custom claims:
 *    - `https://thinkwork.ai/access` === `{ app: STUDIO_APP_ID, org: <non-empty orgId> }`
 *    - `https://thinkwork.ai/data_domains` (`string[]`)
 *    - `https://thinkwork.ai/gei_steward` (`boolean`)
 */
import {
  createPublicKey,
  type JsonWebKey,
  timingSafeEqual,
  verify,
} from "node:crypto";

export const ACCESS_CLAIM = "https://thinkwork.ai/access";
export const DATA_DOMAINS_CLAIM = "https://thinkwork.ai/data_domains";
export const GEI_STEWARD_CLAIM = "https://thinkwork.ai/gei_steward";

export interface VerifiedStudioIdentity {
  sub: string;
  email: string;
  name: string | null;
  orgId: string;
  appId: string;
  dataDomains: string[];
  geiSteward: boolean;
  expMs: number;
  idToken: string;
}

export type KeySetReader = (issuer: string) => Promise<JsonWebKey[]>;

const KEYS_CACHE_MS = 10 * 60_000;
const REFETCH_COOLDOWN_MS = 60_000;
const FETCH_TIMEOUT_MS = 5_000;

async function fetchKeySet(issuer: string): Promise<JsonWebKey[]> {
  const response = await fetch(`${issuer}/api/auth/jwks`, {
    headers: { accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`JWKS endpoint answered ${response.status}`);
  }
  const body = (await response.json()) as { keys?: unknown };
  if (!Array.isArray(body.keys)) {
    throw new Error("JWKS payload missing keys array");
  }
  return body.keys.filter(
    (key): key is JsonWebKey => Boolean(key) && typeof key === "object",
  );
}

/** Per-issuer JWKS cache with key-rotation refetch throttling. */
export function cachedKeySet(read: KeySetReader = fetchKeySet) {
  const cache = new Map<string, { keys: JsonWebKey[]; at: number }>();
  return async (
    issuer: string,
    kid: string | null,
    now: number,
  ): Promise<JsonWebKey[]> => {
    const entry = cache.get(issuer);
    const fresh = entry !== undefined && now - entry.at < KEYS_CACHE_MS;
    const known = entry?.keys.some((key) => kid === null || key.kid === kid);
    if (entry && fresh && (known || now - entry.at < REFETCH_COOLDOWN_MS)) {
      return entry.keys;
    }
    const keys = await read(issuer);
    cache.set(issuer, { keys, at: now });
    return keys;
  };
}

const defaultKeySet = cachedKeySet();

function parseJwtSegment(segment: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(segment, "base64url").toString("utf8"),
    ) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Constant-time UTF-8 string comparison. */
export function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

function verifyRs256Signature(
  keys: JsonWebKey[],
  kid: string | null,
  token: string,
): boolean {
  const [header, payload, signature] = token.split(".");
  const signingInput = Buffer.from(`${header}.${payload}`, "ascii");
  const sigBytes = Buffer.from(signature ?? "", "base64url");
  return keys
    .filter(
      (key) =>
        key.kty === "RSA" &&
        (key.alg === undefined || key.alg === "RS256") &&
        (key.use === undefined || key.use === "sig") &&
        (kid === null || key.kid === kid),
    )
    .some((key) => {
      try {
        return verify(
          "RSA-SHA256",
          signingInput,
          createPublicKey({ key, format: "jwk" }),
          sigBytes,
        );
      } catch {
        return false;
      }
    });
}

function parseAccessClaim(
  raw: unknown,
  expectedAppId: string,
): { appId: string; orgId: string } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as { app?: unknown; org?: unknown };
  if (typeof record.app !== "string" || !sameText(record.app, expectedAppId)) {
    return null;
  }
  if (typeof record.org !== "string" || record.org.trim() === "") {
    return null;
  }
  return { appId: record.app, orgId: record.org.trim() };
}

function parseDataDomains(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed) seen.add(trimmed);
    }
  }
  return [...seen];
}

/**
 * Verifies a Studio OIDC RS256 ID token and extracts the authorized identity and ThinkWork claims.
 * Fails closed (`null`) on any invalid signature, mismatch, missing access claim, or expiry.
 */
export async function verifyStudioIdToken(
  token: unknown,
  expected: {
    issuer: string;
    appId: string;
    nonce: string;
    now: number;
  },
  keys: (
    issuer: string,
    kid: string | null,
    now: number,
  ) => Promise<JsonWebKey[]> = defaultKeySet,
): Promise<VerifiedStudioIdentity | null> {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;

  const header = parseJwtSegment(parts[0]!);
  const claims = parseJwtSegment(parts[1]!);
  if (!header || !claims || header.alg !== "RS256") return null;

  const kid = typeof header.kid === "string" ? header.kid : null;
  let keySet: JsonWebKey[];
  try {
    keySet = await keys(expected.issuer, kid, expected.now);
  } catch {
    return null;
  }
  if (!verifyRs256Signature(keySet, kid, token)) return null;

  const { iss, aud, exp, nonce, sub, email, email_verified, name } = claims;
  const audiences = Array.isArray(aud) ? aud : [aud];
  if (
    iss !== expected.issuer ||
    !audiences.includes(expected.appId) ||
    (audiences.length > 1 && claims.azp !== expected.appId) ||
    typeof exp !== "number" ||
    !Number.isFinite(exp) ||
    exp * 1000 <= expected.now ||
    typeof nonce !== "string" ||
    !sameText(nonce, expected.nonce) ||
    typeof sub !== "string" ||
    sub.trim() === "" ||
    typeof email !== "string" ||
    email.trim() === "" ||
    email_verified !== true
  ) {
    return null;
  }

  const access = parseAccessClaim(claims[ACCESS_CLAIM], expected.appId);
  if (!access) return null;

  return {
    sub: sub.trim(),
    email: email.trim().toLowerCase(),
    name: typeof name === "string" && name.trim() ? name.trim() : null,
    orgId: access.orgId,
    appId: access.appId,
    dataDomains: parseDataDomains(claims[DATA_DOMAINS_CLAIM]),
    geiSteward: claims[GEI_STEWARD_CLAIM] === true,
    expMs: Math.trunc(exp * 1000),
    idToken: token,
  };
}
