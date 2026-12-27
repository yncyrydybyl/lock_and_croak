/**
 * Hold'em hand evaluator for 5 to 7 cards. Pure and allocation-light.
 *
 * score = cat * 13^5 + five tie-break ranks in base 13 (most significant first). A higher score is
 * a better hand, equal scores split. Suits never break ties.
 * Categories: 0 high card, 1 pair, 2 two pairs, 3 three of a kind, 4 straight, 5 flush,
 * 6 full house, 7 four of a kind, 8 straight flush (a royal flush is the ace-high one).
 */
import { type Card, rankOf, suitOf } from "./cards";

export const CAT = {
  high: 0,
  pair: 1,
  twoPair: 2,
  trips: 3,
  straight: 4,
  flush: 5,
  fullHouse: 6,
  quads: 7,
  straightFlush: 8,
} as const;
export type Cat = (typeof CAT)[keyof typeof CAT];
export const CAT_NAMES = ["high", "pair", "twoPair", "trips", "straight", "flush", "fullHouse", "quads", "straightFlush"] as const;

export interface HandValue {
  score: number;
  cat: Cat;
  /** tie-break ranks, most significant first (for "Two pairs, kings and fives") */
  ranks: number[];
  /** the five cards that make the hand */
  best: Card[];
}

const B13 = 13 ** 5;

/** highest rank of a 5-straight in a 13-bit rank mask, -1 if none; the wheel A-2-3-4-5 gives 3 */
function straightTop(mask: number): number {
  for (let top = 12; top >= 4; top--) {
    const m = 0x1f << (top - 4);
    if ((mask & m) === m) return top;
  }
  return (mask & 0x100f) === 0x100f ? 3 : -1;
}

const counts = new Uint8Array(13);
const suitMask = new Uint16Array(4);
const suitCount = new Uint8Array(4);

function core(cs: readonly Card[]): { cat: Cat; ranks: number[]; flushSuit: number } {
  if (cs.length < 5 || cs.length > 7) throw new Error("evaluate needs 5..7 cards");
  counts.fill(0);
  suitMask.fill(0);
  suitCount.fill(0);
  let rankMask = 0;
  for (const c of cs) {
    const r = rankOf(c);
    const s = suitOf(c);
    counts[r]!++;
    suitMask[s]! |= 1 << r;
    suitCount[s]!++;
    rankMask |= 1 << r;
  }
  let f = -1;
  for (let s = 0; s < 4; s++) if (suitCount[s]! >= 5) f = s;
  if (f >= 0) {
    const sf = straightTop(suitMask[f]!);
    if (sf >= 0) return { cat: CAT.straightFlush, ranks: [sf], flushSuit: f };
  }
  let quad = -1;
  const trips: number[] = [];
  const pairs: number[] = [];
  for (let r = 12; r >= 0; r--) {
    const n = counts[r]!;
    if (n === 4) quad = r;
    else if (n === 3) trips.push(r);
    else if (n === 2) pairs.push(r);
  }
  const topOthers = (n: number, ...skip: number[]) => {
    const out: number[] = [];
    for (let r = 12; r >= 0 && out.length < n; r--) if (counts[r]! > 0 && !skip.includes(r)) out.push(r);
    return out;
  };
  if (quad >= 0) return { cat: CAT.quads, ranks: [quad, ...topOthers(1, quad)], flushSuit: -1 };
  if (trips.length > 0 && (trips.length > 1 || pairs.length > 0)) {
    const t = trips[0]!;
    const p = Math.max(trips[1] ?? -1, pairs[0] ?? -1);
    return { cat: CAT.fullHouse, ranks: [t, p], flushSuit: -1 };
  }
  if (f >= 0) {
    const out: number[] = [];
    for (let r = 12; r >= 0 && out.length < 5; r--) if (suitMask[f]! & (1 << r)) out.push(r);
    return { cat: CAT.flush, ranks: out, flushSuit: f };
  }
  const st = straightTop(rankMask);
  if (st >= 0) return { cat: CAT.straight, ranks: [st], flushSuit: -1 };
  if (trips.length > 0) return { cat: CAT.trips, ranks: [trips[0]!, ...topOthers(2, trips[0]!)], flushSuit: -1 };
  if (pairs.length > 1) {
    const [a, b] = [pairs[0]!, pairs[1]!];
    return { cat: CAT.twoPair, ranks: [a, b, ...topOthers(1, a, b)], flushSuit: -1 };
  }
  if (pairs.length === 1) return { cat: CAT.pair, ranks: [pairs[0]!, ...topOthers(3, pairs[0]!)], flushSuit: -1 };
  return { cat: CAT.high, ranks: topOthers(5), flushSuit: -1 };
}

function toScore(cat: number, ranks: readonly number[]): number {
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 13 + (ranks[i] ?? 0);
  return s;
}

/** score only (fast path for bots, equity sampling and the exhaustive tool) */
export function score(cs: readonly Card[]): number {
  const { cat, ranks } = core(cs);
  return toScore(cat, ranks);
}

export const catOfScore = (s: number): Cat => Math.floor(s / B13) as Cat;

/** the rank sequence the five best cards use, with multiplicity */
function rankPlan(cat: Cat, ranks: number[]): number[] {
  switch (cat) {
    case CAT.straightFlush:
    case CAT.straight: {
      const t = ranks[0]!;
      return t === 3 ? [3, 2, 1, 0, 12] : [t, t - 1, t - 2, t - 3, t - 4];
    }
    case CAT.quads:
      return [ranks[0]!, ranks[0]!, ranks[0]!, ranks[0]!, ranks[1]!];
    case CAT.fullHouse:
      return [ranks[0]!, ranks[0]!, ranks[0]!, ranks[1]!, ranks[1]!];
    case CAT.trips:
      return [ranks[0]!, ranks[0]!, ranks[0]!, ranks[1]!, ranks[2]!];
    case CAT.twoPair:
      return [ranks[0]!, ranks[0]!, ranks[1]!, ranks[1]!, ranks[2]!];
    case CAT.pair:
      return [ranks[0]!, ranks[0]!, ranks[1]!, ranks[2]!, ranks[3]!];
    default:
      return ranks.slice(0, 5);
  }
}

export function evaluate(cs: readonly Card[]): HandValue {
  const { cat, ranks, flushSuit } = core(cs);
  const pool = cs.slice().sort((a, b) => b - a);
  const used = new Set<Card>();
  const best: Card[] = [];
  for (const r of rankPlan(cat, ranks)) {
    const c = pool.find((x) => !used.has(x) && rankOf(x) === r && (flushSuit < 0 || suitOf(x) === flushSuit));
    if (c === undefined) throw new Error("evaluator: no card for plan");
    used.add(c);
    best.push(c);
  }
  return { score: toScore(cat, ranks), cat, ranks, best };
}
