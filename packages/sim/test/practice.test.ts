import { describe, expect, test } from "vitest";
import {
  type Bot,
  POND_BOTS,
  BOT_NAMES,
  GlassFrog,
  botAction,
  botMove,
  createRng,
  equity,
  parseCards as P,
  pondOver,
  pondStars,
  predictHand,
  startBetting,
  stateHash,
  legal,
} from "../src";
import { FakeRoom, mx, opts, passive } from "./harness";

describe("bots", () => {
  test("equity is about right (AA vs one random hand ~85%, 72o ~35%)", () => {
    const rng = createRng(1);
    expect(equity(P("As Ah"), [], 1, 3000, rng)).toBeGreaterThan(0.81);
    expect(equity(P("As Ah"), [], 1, 3000, rng)).toBeLessThan(0.89);
    const low = equity(P("7c 2d"), [], 1, 3000, rng);
    expect(low).toBeGreaterThan(0.29);
    expect(low).toBeLessThan(0.4);
    expect(equity(P("As Ah"), P("Ad Ac Ks"), 3, 200, rng)).toBeGreaterThan(0.97);
    expect(equity(P("As Ah"), [], 0, 10, rng)).toBe(1);
  });
  test("every tier only ever picks legal actions", () => {
    const rng = createRng(9);
    for (let tier = 0; tier < 5; tier++) {
      for (let i = 0; i < 40; i++) {
        const st = startBetting([{ id: "a", stack: 1000 }, { id: "b", stack: 1000 }, { id: "c", stack: 200 }], [10, 20]);
        const me = st.seats[st.actor]!.id;
        const deck = createRng(i * 7 + tier);
        const hole = [deck.int(26), 26 + deck.int(26)];
        const a = botAction({ me, hole, board: [], bet: st }, tier, rng);
        const lg = legal(st)!;
        if (a.a === "check") expect(lg.check).toBe(true);
        if (a.a === "raise" || a.a === "bet") expect(a.to! >= lg.raise!.min && a.to! <= lg.raise!.max).toBe(true);
        if (a.a === "allin") expect(lg.allin).toBeGreaterThan(0);
      }
    }
  });
});

/** one practice session on pond n with the same engine: the human is a glass frog with a passive policy */
function session(n: number, seed: number) {
  const r = new FakeRoom();
  const me = r.frog("me");
  r.sit(me, 0);
  const bots: Bot[] = POND_BOTS[n - 1]!.map((tier, i) => {
    const m = mx(BOT_NAMES[i]!.toLowerCase());
    r.sit(m, i + 1);
    return { mxid: m, tier, client: new GlassFrog(m, `bot-${seed}-${i}`), rng: createRng(seed * 100 + i) };
  });
  r.frogs.delete(me);
  r.frogs.set(me, new GlassFrog(me, "me-" + seed));
  let hands = 0;
  let rejected = 0;
  for (;;) {
    const t = r.table();
    const stacks = bots.map((b) => t.stacks[b.mxid]!);
    if (pondOver(hands, t.stacks[me]!, stacks) || !predictHand(t, r.ts + 1000)) break;
    r.start(me);
    for (let i = 0; i < 400; i++) {
      const tt = r.table();
      if (!tt.hand) break;
      const mv = botMove(tt, opts.room, bots, opts.protocol);
      if (mv) {
        r.post(mv.sender, mv.type, mv.content);
        if (r.table().hand?.lastId === tt.hand.lastId && r.table().hand) rejected++;
        continue;
      }
      if (!r.stepOnce(passive, (m) => m !== me)) break;
    }
    expect(r.table().hand).toBeNull();
    hands++;
  }
  const t = r.table();
  const total = Object.values(t.stacks).reduce((a, b) => a + b, 0);
  const botsBust = bots.every((b) => t.stacks[b.mxid] === 0);
  return { t, hands, rejected, total, stars: pondStars(1000, t.stacks[me]!, botsBust), bots: bots.length };
}

describe("practice ponds", () => {
  test("pond sessions run to the end with the full protocol, bots never post a rejected event", () => {
    for (const n of [1, 4, 8]) {
      const s = session(n, n);
      expect(s.rejected).toBe(0);
      expect(s.total).toBe((s.bots + 1) * 1000);
      expect(s.hands).toBeGreaterThan(0);
      expect(s.hands).toBeLessThanOrEqual(15);
      expect(s.stars).toBeGreaterThanOrEqual(0);
    }
  }, 120_000);
  test("a session is deterministic for the same seeds", () => {
    const a = session(2, 5);
    const b = session(2, 5);
    expect(stateHash(a.t)).toBe(stateHash(b.t));
  }, 60_000);
});
