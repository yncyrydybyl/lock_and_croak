/**
 * Domain-separated hashing: Fiat-Shamir challenges, deterministic nonces, secrets derived from the
 * widget's random bytes, and hash-to-ristretto for the fixed card points. Every part is length
 * prefixed so ("ab","c") and ("a","bc") never collide.
 */
import { ristretto255_hasher } from "@noble/curves/ed25519.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { b64, encodeSc, type Pt, reduce } from "./group";

const te = new TextEncoder();

export function frame(parts: readonly string[]): Uint8Array {
  const bs = parts.map((p) => te.encode(p));
  const out = new Uint8Array(bs.reduce((a, b) => a + 4 + b.length, 0));
  let o = 0;
  for (const b of bs) {
    out[o] = (b.length >>> 24) & 255; out[o + 1] = (b.length >>> 16) & 255; out[o + 2] = (b.length >>> 8) & 255; out[o + 3] = b.length & 255;
    out.set(b, o + 4);
    o += 4 + b.length;
  }
  return out;
}

/** Fiat-Shamir challenge scalar for a domain and its public inputs */
export const challenge = (domain: string, ...parts: string[]): bigint => reduce(sha512(frame([domain, ...parts])));

/** deterministic nonce (EdDSA style): unique per secret and message, never 0 */
export const nonce = (secret: bigint, ...parts: string[]): bigint => reduce(sha512(frame(["lock_and_croak/v1/nonce", encodeSc(secret), ...parts]))) || 1n;

/** a scalar derived from secret bytes (from crypto.getRandomValues in the widget), never 0 */
export const deriveScalar = (domain: string, ...parts: string[]): bigint => reduce(sha512(frame([domain, ...parts]))) || 1n;

/** 32 bytes derived from secret bytes, as base64url */
export const derive32 = (domain: string, ...parts: string[]): string => b64(sha256(frame([domain, ...parts])));

export const hashToPoint = (dst: string, msg: string): Pt => ristretto255_hasher.hashToCurve(te.encode(msg), { DST: dst }) as unknown as Pt;
