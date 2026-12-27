/**
 * ristretto255 helpers (via @noble/curves): points and scalars as base64url (43 chars, 32 bytes).
 * Decoding is strict: a point must be a valid canonical ristretto encoding (and not the identity
 * unless the caller allows it), a scalar must be canonical (below the group order, no stray bits).
 */
import { ristretto255 } from "@noble/curves/ed25519.js";

export const Point = ristretto255.Point;
export type Pt = InstanceType<typeof Point>;
/** the group order */
export const L: bigint = Point.Fn.ORDER;
export const G: Pt = Point.BASE;
export const O: Pt = Point.ZERO;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const IDX = new Map([...B64].map((c, i) => [c, i] as const));

export function b64(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]! + B64[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]!;
  }
  return out;
}

/** strict: exactly 43 chars to 32 bytes, and the encoding must round-trip (no stray low bits) */
export function unb64(s: unknown): Uint8Array | null {
  if (typeof s !== "string" || s.length !== 43) return null;
  const out = new Uint8Array(32);
  let buf = 0, bits = 0, o = 0;
  for (const ch of s) {
    const v = IDX.get(ch);
    if (v === undefined) return null;
    buf = ((buf << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 0xff; }
  }
  return b64(out) === s ? out : null;
}

export const encodePt = (p: Pt): string => b64(p.toBytes());

export function decodePt(s: unknown, allowIdentity = false): Pt | null {
  const b = unb64(s);
  if (!b) return null;
  try {
    const p = Point.fromBytes(b);
    if (!allowIdentity && p.is0()) return null;
    return p;
  } catch {
    return null;
  }
}

export function leToBig(b: Uint8Array): bigint {
  let n = 0n;
  for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(b[i]!);
  return n;
}

export function bigToLe32(n: bigint): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) { out[i] = Number(n & 0xffn); n >>= 8n; }
  return out;
}

export const encodeSc = (n: bigint): string => b64(bigToLe32(((n % L) + L) % L));

/** canonical scalar below the group order, or null */
export function decodeSc(s: unknown): bigint | null {
  const b = unb64(s);
  if (!b) return null;
  const n = leToBig(b);
  return n < L ? n : null;
}

/** 64 uniform bytes to a scalar mod L (bias below 2^-250) */
export const reduce = (b: Uint8Array): bigint => leToBig(b) % L;

/** k·P for a secret k: constant time; k = 0 gives the identity */
export const mulSecret = (p: Pt, k: bigint): Pt => (k % L === 0n ? O : p.multiply(k % L));
/** k·P for public values (audit recomputes, verification): faster, not constant time */
export const mulPublic = (p: Pt, k: bigint): Pt => p.multiplyUnsafe(k % L);
