import { describe, expect, test } from "vitest";
import {
  type Verdict,
  MEDALS,
  creditVerdict,
  detectBluff,
  highestOpen,
  lastFrogStanding,
  levelOf,
  marcadeProgress,
  medalsFromPractice,
  medalsFromVerdict,
  newFrog,
  newPractice,
  parseBluff,
  parseCards as P,
  parseFrog,
  parsePractice,
  pondOpen,
  pondOver,
  pondStars,
  recordPond,
  unlocks,
  xpForLevel,
  mergeGallery,
  emptyTable,
  POND_BOTS,
} from "../src";
import { mx } from "./harness";

const A = mx("pip");
const B = mx("bo");

function verdict(over: Partial<Verdict> = {}): Verdict {
  const cards = new Array(52).fill(null) as (number | null)[];
  const deal = P("7c 2d As Ad Kh 9s 5c 3d Jh");
  deal.forEach((c, i) => (cards[i] = c));
  return {
    hand: "$h1",
    ts: 1,
    kind: "ok",
    void: false,
    seats: [A, B],
    button: B,
    start: { [A]: 1000, [B]: 1000 },
    stacks: { [A]: 1100, [B]: 900 },
    delta: { [A]: 100, [B]: -100 },
    offenders: [],
    faults: [],
    board: P("Kh 9s 5c 3d Jh"),
    shown: {},
    folded: [B],
    endedBy: "fold",
    payout: { returned: {}, pots: [{ amount: 200, eligible: [A], winners: [A], shares: { [A]: 200 } }], won: { [A]: 200 } },
    scores: {},
    cards,
    riverAggressor: A,
    slept: [],
    hash: "x",
    ...over,
  };
}

describe("levels", () => {
  test("level curve 50·n·(n+1)/2 (L5 750, L10 2750)", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(150);
    expect(xpForLevel(5)).toBe(750);
    expect(xpForLevel(10)).toBe(2750);
    expect(levelOf(0)).toBe(1);
    expect(levelOf(149)).toBe(1);
    expect(levelOf(150)).toBe(2);
    expect(levelOf(2749)).toBe(9);
    expect(levelOf(2750)).toBe(10);
  });
  test("unlocks by level", () => {
    expect(unlocks(1)).toMatchObject({ colors: 6, hats: 1, lanterns: 1, goldenLock: false });
    expect(unlocks(2).hats).toBe(2);
    expect(unlocks(7).hats).toBe(7);
    expect(unlocks(8).lanterns).toBe(8);
    expect(unlocks(10).goldenLock).toBe(true);
    expect(unlocks(12)).toMatchObject({ fireflies: true, decorations: 0 });
    expect(unlocks(16).decorations).toBe(2);
  });
});

describe("frog profile", () => {
  test("crediting a verdict: hands, pots, xp, honest streak milestones", () => {
    let f = newFrog(1);
    for (let i = 0; i < 10; i++) f = creditVerdict(f, { ...verdict(), hand: "$h" + i }, A, 2);
    expect(f.hands).toBe(10);
    expect(f.pots).toBe(10);
    expect(f.xp).toBe(10 * 10 + 10 * 5 + 20);
    expect(f.honestStreak).toBe(10);
    expect(f.biggestPot).toBe(200);
    const g = creditVerdict(f, verdict({ kind: "void-audit", void: true, offenders: [A] }), A, 3);
    expect(g.honestStreak).toBe(0);
    expect(g.bestHonest).toBe(10);
    expect(creditVerdict(f, verdict(), mx("stranger"), 3)).toBe(f);
  });
  test("parseFrog validates and drops junk", () => {
    const f = { ...newFrog(5), name: "Pip", medals: ["first_croak"], best: { rank: 8, cards: [1, 2, 3, 4, 5] } };
    expect(parseFrog(JSON.parse(JSON.stringify(f)))).toEqual(f);
    expect(parseFrog({ ...f, look: { color: 9, hat: 0, lantern: 0 } })).toBeNull();
    expect(parseFrog({ ...f, xp: -1 })).toBeNull();
    expect(parseFrog({ ...f, v: 2 })).toBeNull();
    expect(parseFrog({ ...f, name: "x".repeat(25) })).toBeNull();
    expect(parseFrog({ ...f, medals: new Array(17).fill("a") })).toBeNull();
    expect(parseFrog({ ...f, best: { rank: 1, cards: [1, 2] } })).toBeNull();
  });
  test("parseFrog takes a real millisecond timestamp", () => {
    const f = newFrog(1_766_880_000_000);
    expect(parseFrog(JSON.parse(JSON.stringify(f)))).toEqual(f);
    expect(parseFrog({ ...f, ts: -1 })).toBeNull();
    expect(parseFrog({ ...f, ts: 1.5 })).toBeNull();
  });
});

describe("practice ponds", () => {
  test("eight ponds, rising bots, 5 sharp bots on pond 8", () => {
    expect(POND_BOTS).toHaveLength(8);
    expect(POND_BOTS[0]).toEqual([0]);
    expect(POND_BOTS[7]).toEqual([4, 4, 4, 4, 4]);
  });
  test("stars: more than you started, doubled, every bot bust", () => {
    expect(pondStars(1000, 900, false)).toBe(0);
    expect(pondStars(1000, 1000, false)).toBe(0);
    expect(pondStars(1000, 1001, false)).toBe(1);
    expect(pondStars(1000, 2000, false)).toBe(2);
    expect(pondStars(1000, 1500, true)).toBe(3);
    expect(pondStars(1000, 0, true)).toBe(0);
  });
  test("unlocking, best stars kept, marcade progress", () => {
    let p = newPractice();
    expect(pondOpen(p, 1)).toBe(true);
    expect(pondOpen(p, 2)).toBe(false);
    expect(marcadeProgress(p)).toEqual({ stars: 0, level: 1 });
    p = recordPond(p, 1, 2, 10);
    p = recordPond(p, 1, 1, 11);
    expect(p.stars[0]).toBe(2);
    expect(highestOpen(p)).toBe(2);
    expect(marcadeProgress(p)).toEqual({ stars: 0, level: 2 });
    p = recordPond(p, 2, 3, 12);
    expect(marcadeProgress(p)).toEqual({ stars: 0, level: 3 });
    expect(parsePractice(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(parsePractice({ ...p, stars: [4, 0, 0, 0, 0, 0, 0, 0] })).toBeNull();
  });
  test("a practice record saved with a real millisecond ts survives a reload", () => {
    const p = recordPond(newPractice(1_800_000_000_000), 1, 3, 1_800_000_000_123);
    expect(parsePractice(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(parsePractice({ ...p, ts: Date.now() })?.stars[0]).toBe(3);
    expect(parsePractice({ ...p, ts: -1 })).toBeNull();
  });
  test("a session ends after 15 hands or when one side is bust", () => {
    expect(pondOver(14, 500, [100])).toBe(false);
    expect(pondOver(15, 500, [100])).toBe(true);
    expect(pondOver(3, 0, [100])).toBe(true);
    expect(pondOver(3, 500, [0, 0])).toBe(true);
  });
});

describe("bluff gallery", () => {
  test("a river bet that made a better hand fold is a bluff", () => {
    const b = detectBluff(verdict())!;
    expect(b).toMatchObject({ bluffer: A, victim: B, pot: 200 });
    expect(parseBluff(JSON.parse(JSON.stringify(b)))).toEqual(b);
  });
  test("not a bluff: showdown, the folder was worse, no river bet, or a void", () => {
    expect(detectBluff(verdict({ endedBy: "showdown" }))).toBeNull();
    expect(detectBluff(verdict({ riverAggressor: null }))).toBeNull();
    expect(detectBluff(verdict({ kind: "void-audit", void: true }))).toBeNull();
    expect(detectBluff(verdict({ board: P("Kh 9s 5c") }))).toBeNull();
    const cards = verdict().cards!.slice();
    [cards[0], cards[2]] = [cards[2]!, cards[0]!]; // bluffer has the ace now
    [cards[1], cards[3]] = [cards[3]!, cards[1]!];
    expect(detectBluff(verdict({ cards }))).toBeNull();
  });
  test("merge is add-only, newest first, capped at 20", () => {
    const b = detectBluff(verdict())!;
    const many = Array.from({ length: 30 }, (_, i) => ({ ...b, hand: "$h" + i, ts: i }));
    const g = mergeGallery(many.slice(0, 15), many.slice(10));
    expect(g).toHaveLength(20);
    expect(g[0]!.ts).toBe(29);
    expect(mergeGallery(g, g)).toEqual(g);
  });
});

describe("medals", () => {
  test("ten medals with EN and DE names", () => {
    expect(MEDALS).toHaveLength(10);
    for (const m of MEDALS) expect(m.en && m.de && m.icon).toBeTruthy();
  });
  test("from verdicts", () => {
    const f = creditVerdict(newFrog(0), verdict(), A, 1);
    const ms = medalsFromVerdict(verdict(), A, f);
    expect(ms).toEqual(expect.arrayContaining(["first_lock", "first_croak", "bluff_frog"]));
    expect(ms).not.toContain("pond_shark");
    const big = verdict({ payout: { returned: {}, pots: [{ amount: 1200, eligible: [A], winners: [A], shares: { [A]: 1200 } }], won: { [A]: 1200 } } });
    expect(medalsFromVerdict(big, A, f)).toContain("pond_shark");
    const royal = verdict({ endedBy: "showdown", riverAggressor: null, scores: { [A]: 8 * 13 ** 5 + 12 * 13 ** 4 } });
    expect(medalsFromVerdict(royal, A, f)).toContain("lily_royale");
    const side = verdict({
      endedBy: "showdown",
      payout: {
        returned: {},
        pots: [
          { amount: 300, eligible: [A, B], winners: [B], shares: { [B]: 300 } },
          { amount: 200, eligible: [A], winners: [A], shares: { [A]: 200 } },
        ],
        won: { [A]: 200, [B]: 300 },
      },
    });
    expect(medalsFromVerdict(side, A, f)).toContain("side_puddle");
    expect(medalsFromVerdict(side, B, f)).not.toContain("side_puddle");
    expect(medalsFromVerdict(verdict({ kind: "cancel", offenders: [A] }), A, f)).not.toContain("first_lock");
    expect(medalsFromVerdict(verdict(), A, { ...f, honestStreak: 25, hands: 100 })).toEqual(expect.arrayContaining(["honest_lock", "night_shift"]));
  });
  test("last frog standing needs a table that once had 4 frogs", () => {
    const t = emptyTable();
    t.pads = [A, B, null, null, null, null];
    t.stacks = { [A]: 4000, [B]: 0 };
    expect(lastFrogStanding(t, A)).toBe(false);
    t.verdicts = [verdict({ seats: [A, B, mx("c"), mx("d")] })];
    expect(lastFrogStanding(t, A)).toBe(true);
    expect(lastFrogStanding(t, B)).toBe(false);
  });
  test("practice medals", () => {
    const p = recordPond(newPractice(), 8, 3, 1);
    expect(medalsFromPractice(p, 1)).toEqual(["first_croak", "pond_master"]);
    expect(medalsFromPractice(newPractice(), 0)).toEqual([]);
  });
});
