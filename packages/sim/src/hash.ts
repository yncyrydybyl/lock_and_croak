/**
 * Hashes for the sim.
 * - stateHash: FNV-1a 32 over canonical JSON, for "same chain gives the same state" tests and
 *   cheap change detection.
 * - sha256Hex: the hand chain (`hand.prevHand`) uses SHA-256 of the canonical previous verdict.
 */
import { sha256 } from "@noble/hashes/sha2.js";

/** JSON with sorted object keys and no undefined members, so equal values give equal strings. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") {
    if (typeof v === "number" && !Number.isFinite(v)) return "null";
    return JSON.stringify(v) ?? "null";
  }
  if (Array.isArray(v)) return "[" + v.map((x) => (x === undefined ? "null" : canonical(x))).join(",") + "]";
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
}

export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const stateHash = (v: unknown): string => fnv1a(canonical(v)).toString(16).padStart(8, "0");

const enc = new TextEncoder();

export function sha256Hex(s: string): string {
  const d = sha256(enc.encode(s));
  let out = "";
  for (const b of d) out += b.toString(16).padStart(2, "0");
  return out;
}
