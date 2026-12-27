/**
 * Decryption shares: d = sk·C1 with a Chaum-Pedersen proof that log_G pk = log_C1 d, bound to
 * (room, hand, frog, position, pk, C1, d) so a proof cannot be replayed for another card, frog or hand.
 * The proof travels as (c, z); the verifier rebuilds A = z·G - c·pk and B = z·C1 - c·d.
 */
import type { HandCtx, ShareItem } from "@lockcroak/sim";
import { decodePt, decodeSc, encodePt, encodeSc, G, mulPublic, mulSecret, type Pt } from "./group";
import { challenge, nonce } from "./hash";

export const SHARE_DOMAIN = "lock_and_croak/v1/share";

export function computeShare(ctx: Pick<HandCtx, "room" | "hand">, mxid: string, k: number, sk: bigint, c1: string): ShareItem {
  const C1 = decodePt(c1);
  if (!C1) throw new Error("bad C1");
  const pk = encodePt(mulSecret(G, sk));
  const d = encodePt(mulSecret(C1, sk));
  const r = nonce(sk, SHARE_DOMAIN, ctx.room, ctx.hand, mxid, String(k), c1);
  const A = encodePt(mulSecret(G, r)), B = encodePt(mulSecret(C1, r));
  const c = challenge(SHARE_DOMAIN, ctx.room, ctx.hand, mxid, String(k), pk, c1, d, A, B);
  return { k, d, c: encodeSc(c), z: encodeSc(r + c * sk) };
}

export function verifyShare(ctx: Pick<HandCtx, "room" | "hand">, mxid: string, pk: string, c1: string, s: ShareItem): boolean {
  const P = decodePt(pk), C1 = decodePt(c1), D = decodePt(s?.d), c = decodeSc(s?.c), z = decodeSc(s?.z);
  if (!P || !C1 || !D || c === null || z === null) return false;
  const A = mulPublic(G, z).subtract(mulPublic(P, c));
  const B = mulPublic(C1, z).subtract(mulPublic(D, c));
  if (A.is0() || B.is0()) return false;
  return challenge(SHARE_DOMAIN, ctx.room, ctx.hand, mxid, String(s.k), pk, c1, s.d, encodePt(A), encodePt(B)) === c;
}

export const decodeShares = (ds: readonly string[]): Pt[] | null => {
  const out: Pt[] = [];
  for (const d of ds) { const p = decodePt(d); if (!p) return null; out.push(p); }
  return out;
};
