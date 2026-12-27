/**
 * The 52 fixed, public card points M_i = hashToRistretto("lock_and_croak/v1/card", i) and the table
 * that maps a decrypted point back to its card. Nobody knows a discrete log between any two of them.
 */
import type { Ct } from "@lockcroak/sim";
import { encodePt, O, type Pt } from "./group";
import { hashToPoint } from "./hash";

export const CARD_DST = "lock_and_croak/v1/card";

let points: Pt[] | null = null;
let index: Map<string, number> | null = null;

export function cardPoints(): Pt[] {
  if (!points) points = Array.from({ length: 52 }, (_, i) => hashToPoint(CARD_DST, String(i)));
  return points;
}

/** card index of a point, or null when it is not a card */
export function cardOf(p: Pt): number | null {
  if (!index) index = new Map(cardPoints().map((m, i) => [encodePt(m), i] as const));
  return index.get(encodePt(p)) ?? null;
}

/** the open deck (O, M_i): the input of the first shuffle */
export function openDeck(): Ct[] {
  const o = encodePt(O);
  return cardPoints().map((m) => [o, encodePt(m)] as Ct);
}
