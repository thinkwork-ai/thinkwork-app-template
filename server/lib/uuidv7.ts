/**
 * Dependency-free RFC 9562 UUIDv7 generator with monotonic sub-millisecond ordering.
 *
 * Bit layout (128 bits / 16 bytes):
 * - bytes 0..5: 48-bit big-endian Unix timestamp in milliseconds
 * - byte 6: version 7 in high nibble (0x70) | top 4 bits of 12-bit monotonic counter
 * - byte 7: lower 8 bits of 12-bit monotonic counter
 * - byte 8: RFC 4122/9562 variant (0b10xxxxxx) | 6 random bits
 * - bytes 9..15: 56 random bits
 */
import { randomBytes } from "node:crypto";

const UUIDV7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let lastTimestampMs = 0;
let lastSequence = 0;

function formatUuid(bytes: Uint8Array): string {
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Mints a time-ordered RFC 9562 UUIDv7 string.
 * Multiple calls within the same millisecond increment a 12-bit counter so output stays
 * strictly monotonically increasing for database primary keys and ODS extraction.
 */
export function uuidv7(nowMs: number = Date.now()): string {
  let ts = Math.trunc(nowMs);
  if (!Number.isFinite(ts) || ts < 0) ts = Date.now();

  const rand = randomBytes(10);
  let seq: number;

  if (ts > lastTimestampMs) {
    lastTimestampMs = ts;
    // Seed in the lower half (0..2047) so burst calls within the same ms have headroom.
    seq = ((rand[0]! << 8) | rand[1]!) & 0x07ff;
    lastSequence = seq;
  } else {
    ts = lastTimestampMs;
    if (lastSequence < 0x0fff) {
      lastSequence += 1;
      seq = lastSequence;
    } else {
      ts += 1;
      lastTimestampMs = ts;
      seq = ((rand[0]! << 8) | rand[1]!) & 0x07ff;
      lastSequence = seq;
    }
  }

  const bytes = new Uint8Array(16);
  // 48-bit big-endian Unix ms timestamp
  bytes[0] = Math.floor(ts / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(ts / 2 ** 32) & 0xff;
  bytes[2] = (ts >>> 24) & 0xff;
  bytes[3] = (ts >>> 16) & 0xff;
  bytes[4] = (ts >>> 8) & 0xff;
  bytes[5] = ts & 0xff;

  // Version 7 + 12-bit monotonic sequence
  bytes[6] = 0x70 | ((seq >>> 8) & 0x0f);
  bytes[7] = seq & 0xff;

  // Variant 10xxxxxx + 62 random bits
  bytes[8] = 0x80 | (rand[2]! & 0x3f);
  bytes[9] = rand[3]!;
  bytes[10] = rand[4]!;
  bytes[11] = rand[5]!;
  bytes[12] = rand[6]!;
  bytes[13] = rand[7]!;
  bytes[14] = rand[8]!;
  bytes[15] = rand[9]!;

  return formatUuid(bytes);
}

/** Returns true when `value` is a syntactically valid RFC 9562 UUIDv7 string. */
export function isUuidV7(value: string): boolean {
  return UUIDV7_PATTERN.test(value);
}

/** Extracts the 48-bit Unix epoch milliseconds embedded in a UUIDv7, or null if invalid. */
export function uuidv7TimestampMs(value: string): number | null {
  if (!isUuidV7(value)) return null;
  const compact = value.replace(/-/g, "").slice(0, 12);
  return Number.parseInt(compact, 16);
}
