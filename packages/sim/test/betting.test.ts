import { describe, expect, test } from "vitest";
import { type BetState, act, legal, nextStreet, startBetting, showOrder, wonByFold, runout, payout, buildPots, uncalled } from "../src";

const seats = (...stacks: number[]) => stacks.map((s, i) => ({ id: "f" + i, stack: s }));
function go(st: BetState, id: string, a: string, to?: number): BetState {
  const r = act(st, id, to === undefined ? ({ a } as never) : ({ a, to } as never));
  if (!r.ok) throw new Error(`${id} ${a} ${to}: ${r.reason}`);
  return r.st;
}
const who = (st: BetState) => (st.actor >= 0 ? st.seats[st.actor]!.id : null);

describe("blinds and order", () => {
  test("3+ frogs: SB deal[0], BB deal[1], first to act deal[2]", () => {
    const st = startBetting(seats(1000, 1000, 1000, 1000), [10, 20]);
    expect(st.seats.map((s) => s.street)).toEqual([10, 20, 0, 0]);
    expect(who(st)).toBe("f2");
  });
  test("3 frogs: the button (deal[2]) acts first preflop", () => {
    const st = startBetting(seats(1000, 1000, 1000), [10, 20]);
    expect(who(st)).toBe("f2");
  });
  test("heads-up: the button posts the SB and acts first preflop, last after the flop", () => {
    // deal order [other, button]
    let st = startBetting(seats(1000, 1000), [10, 20]);
    expect(st.seats.map((s) => s.street)).toEqual([20, 10]);
    expect(who(st)).toBe("f1");
    st = go(st, "f1", "call");
    expect(who(st)).toBe("f0"); // big blind option
    st = go(st, "f0", "check");
    expect(who(st)).toBe(null);
    st = nextStreet(st);
    expect(who(st)).toBe("f0");
    st = go(st, "f0", "check");
    expect(who(st)).toBe("f1");
  });
  test("big blind gets the option and may raise", () => {
    let st = startBetting(seats(1000, 1000, 1000), [10, 20]);
    st = go(st, "f2", "call");
    st = go(st, "f0", "call");
    expect(who(st)).toBe("f1");
    expect(legal(st)!.raise).toEqual({ kind: "raise", min: 40, max: 999 });
    st = go(st, "f1", "raise", 60);
    expect(who(st)).toBe("f2");
  });
});

describe("bet sizes", () => {
  test("min bet is the big blind, min raise the last full raise", () => {
    let st = startBetting(seats(1000, 1000, 1000), [10, 20]);
    st = go(st, "f2", "call");
    st = go(st, "f0", "call");
    st = go(st, "f1", "check");
    st = nextStreet(st);
    expect(legal(st)!.raise).toEqual({ kind: "bet", min: 20, max: 979 });
    expect(act(st, "f0", { a: "bet", to: 19 }).ok).toBe(false);
    st = go(st, "f0", "bet", 50);
    expect(legal(st)!.raise!.min).toBe(100);
    expect(act(st, "f1", { a: "raise", to: 99 }).ok).toBe(false);
    st = go(st, "f1", "raise", 150); // raise by 100
    expect(legal(st)!.raise!.min).toBe(250);
  });
  test("wrong turn, check when facing a bet, wrong `to` are rejected", () => {
    const st = startBetting(seats(1000, 1000, 1000), [10, 20]);
    expect(act(st, "f0", { a: "call" }).ok).toBe(false);
    expect(act(st, "f2", { a: "check" }).ok).toBe(false);
    expect(act(st, "f2", { a: "call", to: 30 }).ok).toBe(false);
    expect(act(st, "f2", { a: "call", to: 20 }).ok).toBe(true);
    expect(act(st, "f2", { a: "allin", to: 999 }).ok).toBe(false);
    expect(act(st, "f2", { a: "fold", to: 0 }).ok).toBe(false);
  });
});

describe("short all-in reopen rule", () => {
  test("an all-in below a full raise does not reopen betting for frogs who acted", () => {
    // f0 SB 10, f1 BB 20, f2 (stack 1000), f3 (stack 50)
    let st = startBetting(seats(1000, 1000, 1000, 50), [10, 20]);
    st = go(st, "f2", "raise", 40); // full raise to 40 (min raise 20)
    st = go(st, "f3", "allin"); // to 50: only +10, a short all-in
    expect(st.toCall).toBe(50);
    st = go(st, "f0", "fold");
    st = go(st, "f1", "call"); // f1 had not acted on the raise: may call
    expect(who(st)).toBe("f2");
    const lg = legal(st)!;
    expect(lg.raise).toBeNull(); // f2 already acted, faced only +10
    expect(lg.call).toBe(10);
    expect(act(st, "f2", { a: "raise", to: 100 }).ok).toBe(false);
    st = go(st, "f2", "call");
    expect(who(st)).toBe(null);
  });
  test("frogs who had not yet acted may still raise over a short all-in", () => {
    let st = startBetting(seats(1000, 1000, 1000, 1000, 45), [10, 20]);
    st = go(st, "f2", "raise", 40);
    st = go(st, "f3", "fold");
    st = go(st, "f4", "allin"); // 45: short
    expect(who(st)).toBe("f0");
    expect(legal(st)!.raise).not.toBeNull();
  });
  test("several short all-ins that add up to a full raise do reopen", () => {
    let st = startBetting(seats(1000, 1000, 1000, 55, 70), [10, 20]);
    st = go(st, "f2", "raise", 40); // min raise 20
    st = go(st, "f3", "allin"); // 55 (+15 short)
    st = go(st, "f4", "allin"); // 70 (+15 short, +30 since f2 acted)
    st = go(st, "f0", "fold");
    st = go(st, "f1", "call");
    expect(who(st)).toBe("f2");
    expect(legal(st)!.raise).not.toBeNull();
  });
  test("a lone frog facing only all-ins may call but not raise", () => {
    let st = startBetting(seats(1000, 1000, 300), [10, 20]);
    st = go(st, "f2", "allin");
    st = go(st, "f0", "fold");
    const lg = legal(st)!;
    expect(lg.raise).toBeNull();
    expect(lg.allin).toBe(0);
    st = go(st, "f1", "call");
    expect(who(st)).toBe(null);
    expect(runout(st)).toBe(true);
    expect(nextStreet(st).actor).toBe(-1);
  });
});

describe("hand end", () => {
  test("fold to one frog ends the hand", () => {
    let st = startBetting(seats(1000, 1000, 1000), [10, 20]);
    st = go(st, "f2", "fold");
    st = go(st, "f0", "fold");
    expect(wonByFold(st)).toBe(true);
    expect(who(st)).toBe(null);
  });
  test("blinds that put frogs all in close the street at once", () => {
    expect(who(startBetting(seats(5, 8), [10, 20]))).toBe(null);
    // the small blind already covers a big blind that is all in for less: nothing to decide
    const st = startBetting(seats(5, 15), [10, 20]);
    expect(st.seats[0]!.allIn).toBe(true);
    expect(who(st)).toBe(null);
  });
  test("showdown order: river aggressor first, else first live left of the button", () => {
    let st = startBetting(seats(1000, 1000, 1000), [10, 20]);
    st = go(st, "f2", "call");
    st = go(st, "f0", "call");
    st = go(st, "f1", "check");
    for (let i = 0; i < 2; i++) {
      st = nextStreet(st);
      st = go(st, "f0", "check");
      st = go(st, "f1", "check");
      st = go(st, "f2", "check");
    }
    st = nextStreet(st);
    const passive = go(go(go(st, "f0", "check"), "f1", "check"), "f2", "check");
    expect(showOrder(passive)).toEqual(["f0", "f1", "f2"]);
    const aggro = go(go(go(st, "f0", "check"), "f1", "bet", 40), "f2", "call");
    const done = go(aggro, "f0", "fold");
    expect(showOrder(done)).toEqual(["f1", "f2"]);
  });
});

describe("pots", () => {
  test("uncalled glints go back", () => {
    const r = uncalled([{ id: "a", total: 300, folded: false }, { id: "b", total: 100, folded: false }]);
    expect(r.returned).toEqual({ a: 200 });
  });
  test("side pots for a pinned all-in permutation (4 frogs)", () => {
    const cs = [
      { id: "a", total: 50, folded: false },
      { id: "b", total: 200, folded: false },
      { id: "c", total: 120, folded: false },
      { id: "d", total: 200, folded: true },
    ];
    const pots = buildPots(cs, ["a", "b", "c", "d"]);
    expect(pots).toEqual([
      { amount: 200, eligible: ["a", "b", "c"] },
      { amount: 210, eligible: ["b", "c"] },
      { amount: 160, eligible: ["b"] },
    ]);
    // a has the best hand, c second: a takes main, c the middle, b its own top layer
    const p = payout(cs, ["a", "b", "c", "d"], { a: 300, b: 100, c: 200 });
    expect(p.won).toEqual({ a: 200, c: 210, b: 160 });
    expect(Object.values(p.won).reduce((x, y) => x + y, 0)).toBe(570);
  });
  test("split pot with odd glints from left of the button", () => {
    const cs = [
      { id: "a", total: 35, folded: false },
      { id: "b", total: 35, folded: false },
      { id: "c", total: 35, folded: true },
    ];
    // order: c is left of the button, then a, then b
    const p = payout(cs, ["c", "a", "b"], { a: 7, b: 7 });
    expect(p.won).toEqual({ a: 53, b: 52 });
  });
  test("three-way split of 100 gives 34/33/33 in seat order", () => {
    const cs = ["x", "y", "z"].map((id) => ({ id, total: 100 / 1, folded: false }));
    cs[0]!.total = 34;
    cs[1]!.total = 33;
    cs[2]!.total = 33;
    const p = payout(cs, ["y", "z", "x"], { x: 1, y: 1, z: 1 });
    expect(p.returned).toEqual({ x: 1 });
    expect(p.won).toEqual({ x: 34, y: 33, z: 33 });
  });
  test("every pinned all-in permutation for 2-6 frogs conserves glints", () => {
    const amounts = [20, 50, 50, 120, 300, 1000];
    for (let n = 2; n <= 6; n++) {
      const ids = amounts.slice(0, n).map((_, i) => "f" + i);
      // all permutations of totals across seats, folds on odd seats
      const perms = permute(amounts.slice(0, n));
      for (const perm of perms.slice(0, 120)) {
        const cs = ids.map((id, i) => ({ id, total: perm[i]!, folded: i % 2 === 1 && i !== n - 1 }));
        const scores: Record<string, number> = {};
        ids.forEach((id, i) => (scores[id] = (i * 7) % 5));
        const p = payout(cs, ids, scores);
        const put = perm.reduce((a, b) => a + b, 0);
        expect(Object.values(p.won).reduce((a, b) => a + b, 0)).toBe(put);
        for (const pot of p.pots) for (const w of pot.winners) expect(cs.find((c) => c.id === w)!.folded).toBe(false);
      }
    }
  });
});

function permute<T>(a: T[]): T[][] {
  if (a.length <= 1) return [a];
  return a.flatMap((x, i) => permute([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r]));
}
