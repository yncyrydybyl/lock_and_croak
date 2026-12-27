/**
 * Card ids 0..51. suit = floor(id / 13) (0 clubs, 1 diamonds, 2 hearts, 3 spades),
 * rank = id % 13 (0 = two ... 8 = ten, 9 = jack, 10 = queen, 11 = king, 12 = ace).
 * The same ids index the fixed card points in packages/cards.
 */
export type Card = number;

export const SUITS = ["c", "d", "h", "s"] as const;
export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"] as const;

export const rankOf = (c: Card): number => c % 13;
export const suitOf = (c: Card): number => Math.floor(c / 13);
export const card = (rank: number, suit: number): Card => suit * 13 + rank;
export const isCard = (c: unknown): c is Card => Number.isInteger(c) && (c as number) >= 0 && (c as number) < 52;

export const DECK: readonly Card[] = Array.from({ length: 52 }, (_, i) => i);

/** "As", "Td", "2c" */
export const cardStr = (c: Card): string => RANKS[rankOf(c)]! + SUITS[suitOf(c)]!;

/** Parse "As Kd" / ["As","Kd"] (tests and tools). */
export function parseCards(s: string | string[]): Card[] {
  const parts = Array.isArray(s) ? s : s.trim().split(/\s+/).filter(Boolean);
  return parts.map((p) => {
    const r = RANKS.indexOf(p[0]!.toUpperCase() as (typeof RANKS)[number]);
    const u = SUITS.indexOf(p[1]!.toLowerCase() as (typeof SUITS)[number]);
    if (r < 0 || u < 0 || p.length !== 2) throw new Error("bad card " + p);
    return card(r, u);
  });
}
