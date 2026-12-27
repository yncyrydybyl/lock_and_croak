/**
 * Frog profile, XP, levels, unlocks and the practice ponds. Nothing here changes the odds.
 *
 * - The frog profile (`io.lock_and_croak.frog`, state key = own mxid) is written only by its owner.
 *   Its counters are the frog's own claims for medals and the pond board, never for glints.
 * - Practice stars live on the device (`Practice`), they never count for room boards.
 */
import { CAT } from "./evaluator";
import { type Obj, isInt, isObj, isStr } from "./parse";
import type { Verdict } from "./table";

// ------------------------------------------------------------------ levels

/**
 * XP needed to reach level n: 0 for level 1, else 50·n·(n+1)/2 (L2 150, L5 750, L10 2750).
 * GAME.md §5 pins L5 at 750 and L10 at 2750; both follow this formula.
 */
export function xpForLevel(n: number): number {
  if (n <= 1) return 0;
  return (50 * n * (n + 1)) / 2;
}

export function levelOf(xp: number): number {
  let n = 1;
  while (n < 99 && xp >= xpForLevel(n + 1)) n++;
  return n;
}

/** progress inside the current level, 0..1 */
export function levelProgress(xp: number): number {
  const n = levelOf(xp);
  const a = xpForLevel(n);
  const b = xpForLevel(n + 1);
  return Math.min(1, Math.max(0, (xp - a) / (b - a)));
}

export const XP = { hand: 10, pot: 5, honestMilestone: 20, honestEvery: 10 } as const;

export const COLORS = 6;
export const HATS = ["none", "lilyBud", "acornCap", "reedCrown", "beanie", "flower", "headphones"] as const;
export const LANTERNS = 8;

export interface Unlocks {
  colors: number;
  /** hats 0..hats-1 may be worn (0 = no hat) */
  hats: number;
  lanterns: number;
  goldenLock: boolean;
  fireflies: boolean;
  decorations: number;
}

export function unlocks(level: number): Unlocks {
  return {
    colors: COLORS,
    hats: Math.min(HATS.length, level >= 2 ? level : 1),
    lanterns: level >= 8 ? LANTERNS : 1,
    goldenLock: level >= 10,
    fireflies: level >= 12,
    decorations: level >= 14 ? Math.floor((level - 12) / 2) : 0,
  };
}

// ------------------------------------------------------------------ frog profile

export interface Look {
  color: number;
  hat: number;
  lantern: number;
}

export interface Frog {
  v: 1;
  name?: string;
  look: Look;
  xp: number;
  level: number;
  hands: number;
  honestStreak: number;
  bestHonest: number;
  pots: number;
  biggestPot: number;
  best?: { rank: number; cards: number[] };
  medals: string[];
  ts: number;
}

export const MAX_MEDALS = 16;

export function newFrog(ts: number, color = 0): Frog {
  return { v: 1, look: { color, hat: 0, lantern: 0 }, xp: 0, level: 1, hands: 0, honestStreak: 0, bestHonest: 0, pots: 0, biggestPot: 0, medals: [], ts };
}

const cnt = (v: unknown) => isInt(v, 0, 1e9);

export function parseFrog(c: unknown): Frog | null {
  if (!isObj(c) || c.v !== 1) return null;
  const l = c.look;
  if (!isObj(l) || !isInt(l.color, 0, COLORS - 1) || !isInt(l.hat, 0, 15) || !isInt(l.lantern, 0, 7)) return null;
  for (const k of ["xp", "level", "hands", "honestStreak", "bestHonest", "pots", "biggestPot"]) if (!cnt(c[k])) return null;
  // ts is a millisecond timestamp (about 1.7e12), not a counter
  if (!isInt(c.ts, 0)) return null;
  if (!Array.isArray(c.medals) || c.medals.length > MAX_MEDALS || !c.medals.every((m) => isStr(m, 32) && /^[a-z_]+$/.test(m))) return null;
  const f: Frog = {
    v: 1,
    look: { color: l.color, hat: l.hat, lantern: l.lantern },
    xp: c.xp as number,
    level: c.level as number,
    hands: c.hands as number,
    honestStreak: c.honestStreak as number,
    bestHonest: c.bestHonest as number,
    pots: c.pots as number,
    biggestPot: c.biggestPot as number,
    medals: [...new Set(c.medals as string[])],
    ts: c.ts as number,
  };
  if (c.name !== undefined) {
    if (!isStr(c.name, 24)) return null;
    f.name = c.name;
  }
  if (c.best !== undefined) {
    const b = c.best as Obj;
    if (!isObj(b) || !isInt(b.rank, 0, 8) || !Array.isArray(b.cards) || b.cards.length !== 5 || !b.cards.every((x) => isInt(x, 0, 51))) return null;
    f.best = { rank: b.rank, cards: (b.cards as number[]).slice() };
  }
  return f;
}

/** Credit one verdict to frog `me` (pure; the caller makes it idempotent per hand id). */
export function creditVerdict(f0: Frog, v: Verdict, me: string, ts: number): Frog {
  if (!v.seats.includes(me)) return f0;
  const f: Frog = { ...f0, look: { ...f0.look }, medals: f0.medals.slice(), ts };
  if (v.kind === "ok") {
    f.hands++;
    f.xp += XP.hand;
    const won = (v.payout?.pots ?? []).filter((p) => p.winners.includes(me));
    f.pots += won.length;
    f.xp += XP.pot * won.length;
    for (const p of won) f.biggestPot = Math.max(f.biggestPot, p.amount);
    f.honestStreak++;
    if (f.honestStreak % XP.honestEvery === 0) f.xp += XP.honestMilestone;
    f.bestHonest = Math.max(f.bestHonest, f.honestStreak);
  } else if (v.offenders.includes(me) && v.kind !== "cancel") {
    f.honestStreak = 0;
  }
  f.level = levelOf(f.xp);
  return f;
}

/** Remember the best hand frog `me` showed (rank = category). */
export function creditBestHand(f: Frog, rank: number, cards: number[], score: number, prevScore: number | undefined): Frog {
  if (prevScore !== undefined && score <= prevScore) return f;
  if (f.best && f.best.rank > rank) return f;
  return { ...f, best: { rank, cards: cards.slice(0, 5) } };
}

export const isRoyal = (rank: number) => rank >= CAT.straightFlush;

// ------------------------------------------------------------------ practice ponds

export const PONDS = 8;
/** bot tiers per pond: Pond 1 = 1 easy bot ... Pond 8 = 5 sharp bots */
export const POND_BOTS: readonly (readonly number[])[] = [[0], [0, 0], [0, 1], [1, 1, 1], [1, 2, 2], [2, 2, 3, 3], [3, 3, 3, 4, 4], [4, 4, 4, 4, 4]];
export const POND_HANDS = 15;
export const BOT_NAMES = ["Pip", "Bo", "Moss", "Lulu", "Fennel", "Dot"] as const;

export interface Practice {
  v: 1;
  /** best stars per pond, 0..3 */
  stars: number[];
  ts: number;
}

export const newPractice = (): Practice => ({ v: 1, stars: new Array(PONDS).fill(0), ts: 0 });

export function parsePractice(c: unknown): Practice | null {
  if (!isObj(c) || c.v !== 1 || !Array.isArray(c.stars) || c.stars.length !== PONDS || !c.stars.every((s) => isInt(s, 0, 3)) || !isInt(c.ts, 0)) return null;
  return { v: 1, stars: (c.stars as number[]).slice(), ts: c.ts as number };
}

/** 1 star for finishing with more than you started, 2 for doubling, 3 for busting every bot */
export function pondStars(start: number, end: number, botsBust: boolean): number {
  if (botsBust && end > 0) return 3;
  if (end >= 2 * start) return 2;
  if (end > start) return 1;
  return 0;
}

/** pond n (1-based) is open when the previous one has a star */
export const pondOpen = (p: Practice, n: number) => n === 1 || (n >= 2 && n <= PONDS && (p.stars[n - 2] ?? 0) >= 1);
export const highestOpen = (p: Practice) => {
  let n = 1;
  while (n < PONDS && pondOpen(p, n + 1)) n++;
  return n;
};

export function recordPond(p: Practice, n: number, stars: number, ts: number): Practice {
  const s = p.stars.slice();
  s[n - 1] = Math.max(s[n - 1] ?? 0, Math.min(3, Math.max(0, stars)));
  return { v: 1, stars: s, ts };
}

/** payload for io.marcade.progress */
export function marcadeProgress(p: Practice): { stars: number; level: number } {
  const level = highestOpen(p);
  return { stars: p.stars[level - 1] ?? 0, level };
}

/** a practice session ends after POND_HANDS hands or when one side is bust */
export function pondOver(hands: number, me: number, bots: readonly number[]): boolean {
  return hands >= POND_HANDS || me <= 0 || bots.every((b) => b <= 0);
}
