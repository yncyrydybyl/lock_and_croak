/**
 * Shaking the jar: a 32-byte seed gives, through HKDF-SHA-256, a Fisher-Yates permutation and 52
 * re-mask scalars. The frog posts the new deck and a commitment to the seed; it reveals the seed after
 * the hand and every client recomputes the exact deck (commit and reveal). A real zero-knowledge
 * shuffle proof can replace the reveal later without changing the event shapes.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import type { Ct } from "@lockcroak/sim";
import { type CtP, remask, remaskPublic } from "./elgamal";
import { decodePt, encodePt, leToBig, type Pt, reduce, unb64 } from "./group";
import { derive32 } from "./hash";

const te = new TextEncoder();

/** the shuffle seed of a frog for a hand, from its secret bytes */
export const seedOf = (secret: string, hand: string): string => derive32("lock_and_croak/v1/seed", secret, hand);

export function commitOf(hand: string, mxid: string, seed: string): string {
  const d = sha256(te.encode("lock_and_croak/v1/commit" + "|" + hand + "|" + mxid + "|" + seed));
  let out = "";
  for (const b of d) out += b.toString(16).padStart(2, "0");
  return out;
}

/** permutation (out[k] = in[perm[k]]) and 52 re-mask scalars from a seed; null for a malformed seed */
export function shuffleParams(hand: string, mxid: string, seed: string): { perm: number[]; scalars: bigint[] } | null {
  const ikm = unb64(seed);
  if (!ikm) return null;
  const info = `lock_and_croak/v1/shuffle|${hand}|${mxid}`;
  const pr = hkdf(sha256, ikm, undefined, te.encode(info + "|perm"), 51 * 8);
  const sr = hkdf(sha256, ikm, undefined, te.encode(info + "|mask"), 52 * 64);
  const perm = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51, n = 0; i > 0; i--, n++) {
    const j = Number(leToBig(pr.subarray(n * 8, n * 8 + 8)) % BigInt(i + 1));
    [perm[i], perm[j]] = [perm[j]!, perm[i]!];
  }
  const scalars = Array.from({ length: 52 }, (_, k) => reduce(sr.subarray(k * 64, k * 64 + 64)) || 1n);
  return { perm, scalars };
}

export function decodeDeck(deck: readonly Ct[], allowIdentityC1 = false): CtP[] | null {
  if (deck.length !== 52) return null;
  const out: CtP[] = [];
  for (const ct of deck) {
    const a = decodePt(ct[0], allowIdentityC1), b = decodePt(ct[1]);
    if (!a || !b) return null;
    out.push([a, b]);
  }
  return out;
}

export const encodeDeck = (deck: readonly CtP[]): Ct[] => deck.map(([a, b]) => [encodePt(a), encodePt(b)] as Ct);

/** apply a shuffle: secret for the frog's own deck, public for the audit recompute */
export function applyShuffle(deckIn: readonly CtP[], p: { perm: number[]; scalars: bigint[] }, PK: Pt, secret: boolean): CtP[] {
  const f = secret ? remask : remaskPublic;
  return p.perm.map((from, k) => f(deckIn[from]!, p.scalars[k]!, PK));
}
