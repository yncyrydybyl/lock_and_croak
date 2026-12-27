/**
 * ElGamal on ristretto255 under the joint key PK: a card is (C1, C2) = (s·G, M + s·PK). Re-masking
 * adds fresh randomness without changing the card; opening subtracts every frog's share d_j = sk_j·C1.
 */
import { G, mulPublic, mulSecret, type Pt } from "./group";

export type CtP = readonly [Pt, Pt];

export const mask = (M: Pt, s: bigint, PK: Pt): CtP => [mulSecret(G, s), M.add(mulSecret(PK, s))];

/** secret re-mask (constant time) for a frog's own shuffle */
export const remask = (ct: CtP, s: bigint, PK: Pt): CtP => [ct[0].add(mulSecret(G, s)), ct[1].add(mulSecret(PK, s))];

/** the same re-mask with public scalars (the audit recompute after the seed is revealed) */
export const remaskPublic = (ct: CtP, s: bigint, PK: Pt): CtP => [ct[0].add(mulPublic(G, s)), ct[1].add(mulPublic(PK, s))];

/** C2 - Σ d_j */
export function unmask(ct: CtP, ds: readonly Pt[]): Pt {
  let m = ct[1];
  for (const d of ds) m = m.subtract(d);
  return m;
}
