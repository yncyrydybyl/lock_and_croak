/**
 * The Bluff Gallery: the audit opens every hole card, so a pot won without a showdown can be
 * checked afterwards. A bluff is a pot won by the river aggressor without a showdown, where the
 * audit shows that a frog who folded held the better hand on the full board.
 */
import type { Card } from "./cards";
import { score } from "./evaluator";
import { type Obj, isEventId, isInt, isMxid, isObj } from "./parse";
import { type Verdict, holePositions } from "./table";

export interface Bluff {
  hand: string;
  ts: number;
  bluffer: string;
  victim: string;
  pot: number;
  bluffCards: Card[];
  victimCards: Card[];
  board: Card[];
}

export const MAX_GALLERY = 20;

export function holeFromAudit(v: Verdict, mxid: string): Card[] | null {
  const s = v.seats.indexOf(mxid);
  if (s < 0 || !v.cards) return null;
  const cs = holePositions(s).map((k) => v.cards![k]);
  return cs.every((c) => c !== null && c !== undefined) ? (cs as Card[]) : null;
}

/** the board as dealt by the audit (all five cards, even if the hand ended early) */
export function fullBoard(v: Verdict): Card[] | null {
  if (!v.cards) return null;
  const n = v.seats.length;
  const cs = [0, 1, 2, 3, 4].map((i) => v.cards![2 * n + i]);
  return cs.every((c) => c !== null && c !== undefined) ? (cs as Card[]) : null;
}

export function detectBluff(v: Verdict): Bluff | null {
  if (v.kind !== "ok" || v.endedBy !== "fold" || !v.riverAggressor || v.board.length !== 5 || !v.payout) return null;
  const w = v.riverAggressor;
  if (!v.payout.pots.every((p) => p.winners.length === 1 && p.winners[0] === w)) return null;
  const mine = holeFromAudit(v, w);
  if (!mine) return null;
  const my = score([...mine, ...v.board]);
  let victim: string | null = null;
  let vs = -1;
  let vc: Card[] = [];
  for (const m of v.folded) {
    const h = holeFromAudit(v, m);
    if (!h) continue;
    const s = score([...h, ...v.board]);
    if (s > my && s > vs) {
      victim = m;
      vs = s;
      vc = h;
    }
  }
  if (!victim) return null;
  const pot = v.payout.pots.reduce((a, p) => a + p.amount, 0);
  return { hand: v.hand, ts: v.ts, bluffer: w, victim, pot, bluffCards: mine, victimCards: vc, board: v.board.slice() };
}

const cards = (v: unknown, n: number): v is Card[] => Array.isArray(v) && v.length === n && v.every((c) => isInt(c, 0, 51));

export function parseBluff(c: unknown): Bluff | null {
  if (!isObj(c)) return null;
  const o = c as Obj;
  if (!isEventId(o.hand) || !isInt(o.ts, 0) || !isMxid(o.bluffer) || !isMxid(o.victim) || !isInt(o.pot, 0, 1e9)) return null;
  if (!cards(o.bluffCards, 2) || !cards(o.victimCards, 2) || !cards(o.board, 5)) return null;
  return { hand: o.hand, ts: o.ts, bluffer: o.bluffer, victim: o.victim, pot: o.pot, bluffCards: o.bluffCards.slice(), victimCards: o.victimCards.slice(), board: o.board.slice() };
}

/** add-only merge by hand id, newest first, capped */
export function mergeGallery(a: readonly Bluff[], b: readonly Bluff[]): Bluff[] {
  const m = new Map<string, Bluff>();
  for (const x of [...a, ...b]) if (!m.has(x.hand)) m.set(x.hand, x);
  return [...m.values()].sort((x, y) => y.ts - x.ts || (x.hand < y.hand ? -1 : 1)).slice(0, MAX_GALLERY);
}
