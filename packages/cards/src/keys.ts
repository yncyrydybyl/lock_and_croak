/**
 * Per-hand keys: sk from the widget's secret bytes, pk = sk·G, a Schnorr proof of knowledge bound to
 * (room, hand, frog, pk) so a frog cannot post a key it does not own (no rogue-key trick on the joint
 * key) and a proof cannot be replayed in another hand or by another frog. Joint key PK = Σ pk_j.
 */
import type { HandCtx } from "@lockcroak/sim";
import { decodePt, decodeSc, encodePt, encodeSc, G, mulPublic, mulSecret, O, type Pt } from "./group";
import { challenge, deriveScalar, nonce } from "./hash";

export const KEY_DOMAIN = "lock_and_croak/v1/key";

/** the hand key of a frog, derived from its secret bytes */
export const keygen = (secret: string, hand: string): bigint => deriveScalar("lock_and_croak/v1/sk", secret, hand);

export const pkOf = (sk: bigint): Pt => mulSecret(G, sk);

export function proveKey(ctx: Pick<HandCtx, "room" | "hand">, mxid: string, sk: bigint): { pk: string; proof: { R: string; z: string } } {
  const pk = encodePt(pkOf(sk));
  const r = nonce(sk, KEY_DOMAIN, ctx.room, ctx.hand, mxid);
  const R = encodePt(mulSecret(G, r));
  const c = challenge(KEY_DOMAIN, ctx.room, ctx.hand, mxid, pk, R);
  return { pk, proof: { R, z: encodeSc(r + c * sk) } };
}

export function verifyKey(ctx: Pick<HandCtx, "room" | "hand">, mxid: string, pk: string, proof: { R: string; z: string }): boolean {
  const P = decodePt(pk), R = decodePt(proof?.R), z = decodeSc(proof?.z);
  if (!P || !R || z === null) return false;
  const c = challenge(KEY_DOMAIN, ctx.room, ctx.hand, mxid, pk, proof.R);
  return mulPublic(G, z).equals(R.add(mulPublic(P, c)));
}

/** Σ pk_j, or null when a key is malformed */
export function aggregateKeys(pks: readonly string[]): Pt | null {
  let acc = O;
  for (const s of pks) {
    const p = decodePt(s);
    if (!p) return null;
    acc = acc.add(p);
  }
  return acc.is0() ? null : acc;
}
