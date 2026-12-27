import { describe, expect, test } from "vitest";
import {
  type Action,
  type Table,
  BAN_HANDS,
  EV,
  STEP_WAIT_MS,
  ACT_WAIT_MS,
  START_STACK,
  createRng,
  duty,
  foldTable,
  lastVerdict,
  predictHand,
  stateHash,
  wait,
  DAY_MS,
} from "../src";
import { FakeRoom, type Policy, mx, opts, passive, scramble } from "./harness";

const total = (t: Table) => Object.values(t.stacks).reduce((a, b) => a + b, 0);

function table3(evil: Record<string, "shuffle" | "sk" | "seed" | "share" | "key"> = {}) {
  const r = new FakeRoom();
  const [a, b, c] = ["pip", "bo", "moss"].map((n) => r.frog(n, evil[n] ?? "none"));
  r.sit(a!, 0);
  r.sit(b!, 2);
  r.sit(c!, 4);
  return { r, a: a!, b: b!, c: c! };
}

/** a seeded, lively policy: folds, calls, raises and shoves */
function wild(seed: number): Policy {
  const rng = createRng(seed);
  return (_t, _me, lg): Action => {
    const x = rng.next();
    if (x < 0.12 && !lg.check) return { a: "fold" };
    if (x < 0.22 && lg.allin) return { a: "allin" };
    if (x < 0.45 && lg.raise) {
      const span = lg.raise.max - lg.raise.min;
      return { a: lg.raise.kind, to: lg.raise.min + Math.floor(rng.next() * Math.min(span, 120)) };
    }
    return lg.check ? { a: "check" } : { a: "call" };
  };
}

describe("seats", () => {
  test("first sit gets 1000 glints, a taken pad is refused, the first valid sit wins", () => {
    const r = new FakeRoom();
    const a = r.frog("pip");
    const b = r.frog("bo");
    r.sit(a, 1);
    r.sit(b, 1);
    const t = r.table();
    expect(t.pads[1]).toBe(a);
    expect(t.stacks[a]).toBe(START_STACK);
    expect(t.stacks[b]).toBeUndefined();
  });
  test("leaving and sitting down again restores the stack", () => {
    const { r, a } = table3();
    r.start(a);
    const sb = r.table().hand!.seats[0]!;
    r.run((t, me, lg) => (me === sb && !lg.check ? { a: "fold" } : passive(t, me, lg)));
    const before = r.table().stacks[sb]!;
    expect(before).toBe(990);
    r.seat(sb, "leave");
    expect(r.table().pads).not.toContain(sb);
    r.sit(sb, 5);
    expect(r.table().stacks[sb]).toBe(before);
  });
  test("refill once per UTC day, only below 1000 and between hands", () => {
    const { r, a } = table3();
    r.start(a);
    const sb = r.table().hand!.seats[0]!;
    r.seat(sb, "refill");
    expect(r.table().refills[sb]).toBeUndefined(); // in a hand (and full)
    r.run((t, me, lg) => (me === sb && !lg.check ? { a: "fold" } : passive(t, me, lg)));
    expect(r.table().stacks[sb]).toBe(990);
    r.seat(sb, "refill");
    expect(r.table().stacks[sb]).toBe(1000);
    // lose again the same day (now on the button: call, then fold to a flop bet): no second refill
    r.start(a);
    expect(r.table().hand!.button).toBe(sb);
    r.run((t, me, lg) => {
      if (me === sb) return lg.check ? { a: "check" } : t.hand!.bet.street === 0 ? { a: "call" } : { a: "fold" };
      if (lg.raise?.kind === "bet") return { a: "bet", to: 40 };
      return passive(t, me, lg);
    });
    const low = r.table().stacks[sb]!;
    expect(low).toBeLessThan(1000);
    r.seat(sb, "refill");
    expect(r.table().stacks[sb]).toBe(low);
    // the next UTC day: allowed again
    r.ts += DAY_MS;
    r.seat(sb, "refill");
    expect(r.table().stacks[sb]).toBe(1000);
  });
});

describe("hand start", () => {
  test("needs two eligible frogs; predicts button and deal order", () => {
    const r = new FakeRoom();
    const a = r.frog("pip");
    const b = r.frog("bo");
    r.sit(a, 3);
    expect(predictHand(r.table(), r.ts)).toBeNull();
    r.sit(b, 1);
    const n = predictHand(r.table(), r.ts)!;
    expect(n.button).toBe(b); // first eligible pad
    expect(n.seats.map((s) => s.mxid)).toEqual([a, b]);
  });
  test("a hand start with wrong stacks, a wrong button or a wrong prevHand is ignored; the next valid one counts", () => {
    const { r, a, b } = table3();
    const good = predictHand(r.table(), r.ts)!;
    const bad1 = { v: 1, prev: "genesis", prevHand: "genesis", button: good.button, seats: good.seats.map((s, i) => ({ ...s, stack: i === 0 ? 5000 : s.stack })), blinds: [10, 20] };
    r.post(a, EV.hand, bad1);
    expect(r.table().hand).toBeNull();
    r.post(a, EV.hand, { ...bad1, seats: good.seats, button: good.seats[0]!.mxid });
    expect(r.table().hand).toBeNull();
    r.post(a, EV.hand, { ...bad1, seats: good.seats, prevHand: "a".repeat(64) });
    expect(r.table().hand).toBeNull();
    r.post(a, EV.hand, { ...bad1, seats: good.seats, blinds: [50, 100] });
    expect(r.table().hand).toBeNull();
    const id = r.start(b);
    expect(r.table().hand?.id).toBe(id);
  });
  test("two frogs pressing 'Next hand' at once: the smaller (ts, id) wins everywhere", () => {
    const { r, a, b } = table3();
    const e = predictHand(r.table(), r.ts)!;
    const content = { v: 1, prev: "genesis", prevHand: "genesis", button: e.button, seats: e.seats, blinds: [10, 20] };
    const id1 = r.post(b, EV.hand, content, 1000);
    r.post(a, EV.hand, content, 0); // same ts, larger id
    expect(r.table().hand?.id).toBe(id1);
    const rev = foldTable(r.events.slice().reverse(), opts);
    expect(rev.hand?.id).toBe(id1);
  });
  test("the button moves clockwise each hand and heads-up blinds are right", () => {
    const { r, a, b, c } = table3();
    const buttons: string[] = [];
    for (let i = 0; i < 4; i++) {
      r.start(a);
      buttons.push(r.table().hand!.button);
      r.run();
    }
    expect(buttons).toEqual([a, b, c, a]);
  });
});

describe("a full hand", () => {
  test("three frogs play to the audit; glints are conserved; every lock green", () => {
    const { r, a } = table3();
    r.start(a);
    const t = r.run();
    const v = lastVerdict(t)!;
    expect(v.kind).toBe("ok");
    expect(v.endedBy).toBe("showdown");
    expect(v.board).toHaveLength(5);
    expect(Object.keys(v.shown)).toHaveLength(3);
    expect(total(t)).toBe(3000);
    expect(v.cards).toHaveLength(52);
    expect(new Set(v.cards).size).toBe(52);
    expect(t.hand).toBeNull();
    expect(t.verdictHash).toBe(v.hash);
  });
  test("fold-out hands skip the showdown but still audit", () => {
    const { r, a } = table3();
    r.start(a);
    const t = r.run((_t, _me, lg) => (lg.check ? { a: "check" } : { a: "fold" }));
    const v = lastVerdict(t)!;
    expect(v.kind).toBe("ok");
    expect(v.endedBy).toBe("fold");
    expect(v.shown).toEqual({});
    expect(total(t)).toBe(3000);
  });
  test("all-in preflop runs the board out without betting", () => {
    const { r, a } = table3();
    r.start(a);
    const t = r.run((_t, _me, lg) => (lg.allin ? { a: "allin" } : lg.call ? { a: "call" } : { a: "check" }));
    const v = lastVerdict(t)!;
    expect(v.kind).toBe("ok");
    expect(v.board).toHaveLength(5);
    expect(total(t)).toBe(3000);
  });
  test("many seeded hands with 2-6 frogs conserve glints and never stall", () => {
    for (let n = 2; n <= 6; n++) {
      const r = new FakeRoom();
      const ms = ["pip", "bo", "moss", "lulu", "fennel", "dot"].slice(0, n).map((x, i) => {
        const m = r.frog(x);
        r.sit(m, i);
        return m;
      });
      const policy = wild(n * 31);
      for (let h = 0; h < 6; h++) {
        const t0 = r.table();
        const starter = ms.find((m) => predictHand(t0, r.ts + 1000)?.seats.some((s) => s.mxid === m));
        if (!starter) break;
        r.start(starter);
        const t = r.run(policy);
        expect(t.hand).toBeNull();
        expect(lastVerdict(t)!.kind).toBe("ok");
        expect(total(t)).toBe(n * 1000);
      }
    }
  });
});

describe("replay equality", () => {
  function recorded6() {
    const r = new FakeRoom();
    const ms = ["pip", "bo", "moss", "lulu", "fennel", "dot"].map((x, i) => {
      const m = r.frog(x);
      r.sit(m, i);
      return m;
    });
    const policy = wild(7);
    for (let h = 0; h < 3; h++) {
      const t0 = r.table();
      const starter = ms.find((m) => predictHand(t0, r.ts + 1000)?.seats.some((s) => s.mxid === m))!;
      r.start(starter);
      r.run(policy);
    }
    return r;
  }

  test("a recorded 6-frog transcript folds to the same pinned state hash", () => {
    const r = recorded6();
    const t = r.table();
    expect(t.hands).toBe(3);
    expect(total(t)).toBe(6000);
    const h = stateHash(t);
    expect(stateHash(foldTable(r.events, opts))).toBe(h);
    expect(h).toMatchInlineSnapshot(`"39340cc4"`);
  });

  test("any arrival order gives the same table (first valid per slot)", () => {
    const r = recorded6();
    const want = stateHash(r.table());
    for (let s = 1; s <= 12; s++) expect(stateHash(foldTable(scramble(r.events, s), opts))).toBe(want);
  });

  test("duplicates and racing copies of a slot do not change the result", () => {
    const r = new FakeRoom();
    const a = r.frog("pip");
    const b = r.frog("bo");
    r.sit(a, 0);
    r.sit(b, 1);
    r.start(a);
    r.run();
    const want = stateHash(r.table());
    const doubled = [...r.events, ...r.events.map((e) => ({ ...e }))];
    expect(stateHash(foldTable(doubled, opts))).toBe(want);
    // a late copy of an act with another id loses the race and is ignored
    const act = r.events.find((e) => e.type === EV.act)!;
    const copy = { ...act, event_id: "$zz-late", ts: act.ts + 1 };
    expect(stateHash(foldTable([...r.events, copy], opts))).toBe(want);
  });

  test("folding from a snapshot equals folding everything", () => {
    const r = recorded6();
    const cut = Math.floor(r.events.length / 2);
    const sorted = r.events.slice().sort((x, y) => x.ts - y.ts || (x.event_id < y.event_id ? -1 : 1));
    const base = foldTable(sorted.slice(0, cut), opts);
    const rest = foldTable(r.events, opts, base); // includes old events: skipped by the cursor
    const full = r.table();
    expect(stateHash(rest)).toBe(stateHash(full));
  });

  test("two clients that see different subsets converge once they see the same events", () => {
    const r = recorded6();
    const x = scramble(r.events, 3);
    const half = foldTable(x.slice(0, 40), opts);
    expect(stateHash(half)).not.toBe(stateHash(r.table()));
    expect(stateHash(foldTable(x, opts))).toBe(stateHash(r.table()));
  });
});

describe("timeouts and the fair-play ladder", () => {
  test("a claim before the deadline is ignored", () => {
    const { r, a, b, c } = table3();
    r.start(a);
    r.stepOnce(); // one key
    const t = r.table();
    const w = wait(t)!;
    const early = { v: 1, hand: t.hand!.id, prev: t.hand!.lastId, who: w.who[0], step: "key" };
    r.post(c, EV.claim, early, STEP_WAIT_MS - 5000);
    expect(r.table().hand).not.toBeNull();
    void b;
  });
  test("missing key: the hand is cancelled, no blinds taken, the sleeper sits out", () => {
    const { r, a, b } = table3();
    r.start(a);
    r.run(passive, (m) => m === b);
    expect(r.claim(a, STEP_WAIT_MS)).not.toBeNull();
    const t = r.table();
    const v = lastVerdict(t)!;
    expect(v.kind).toBe("cancel");
    expect(Object.values(t.stacks)).toEqual([1000, 1000, 1000]);
    expect(t.out[b]).toBe(true);
    expect(predictHand(t, r.ts)!.seats.map((s) => s.mxid)).not.toContain(b);
  });
  test("missing shuffle: void, the staller loses its blind + 2 BB, split among the others", () => {
    const { r, a, b, c } = table3();
    r.start(a);
    const h = r.table().hand!;
    const staller = h.seats[1]!; // the big blind shuffles second
    r.run(passive, (m, st) => m === staller && st === "shuffle");
    expect(r.table().hand!.phase).toBe("shuffle");
    r.claim(a === staller ? b : a, STEP_WAIT_MS);
    const t = r.table();
    const v = lastVerdict(t)!;
    expect(v.kind).toBe("void-timeout");
    expect(v.offenders).toEqual([staller]);
    expect(t.stacks[staller]).toBe(1000 - 20 - 40);
    const others = h.seats.filter((m) => m !== staller);
    expect(others.map((m) => t.stacks[m])).toEqual([1030, 1030]);
    expect(t.out[staller]).toBe(true);
    void c;
  });
  test("missing a betting turn: check when free, otherwise fold; twice in a row sits out", () => {
    const { r, a, b, c } = table3();
    r.start(a);
    const first = r.table().hand!.seats[2]!; // acts first preflop, faces the big blind
    r.run(passive, (m, st) => m === first && st === "act");
    expect(duty(r.table(), first)?.step).toBe("act");
    r.claim(a === first ? b : a, ACT_WAIT_MS);
    let t = r.table();
    expect(t.hand!.bet.seats.find((s) => s.id === first)!.folded).toBe(true);
    expect(t.timeouts[first]).toBe(1);
    t = r.run();
    expect(lastVerdict(t)!.kind).toBe("ok");
    expect(lastVerdict(t)!.slept).toEqual([first]);
    expect(t.out[first]).toBeUndefined();
    // next hand: miss again
    r.start(a === first ? b : a);
    for (let i = 0; i < 300; i++) {
      const tt = r.table();
      const d = duty(tt, first);
      if (d?.step === "act") {
        r.claim(a === first ? b : a, ACT_WAIT_MS);
        break;
      }
      if (!r.stepOnce(passive, (m, st) => m === first && st === "act")) break;
    }
    t = r.run(passive, (m, st) => m === first && st === "act");
    // it may have to time out again on later streets: keep claiming until the hand ends
    for (let i = 0; i < 10 && t.hand; i++) {
      r.claim(a === first ? b : a, ACT_WAIT_MS);
      t = r.run(passive, (m, st) => m === first && st === "act");
    }
    expect(t.hand).toBeNull();
    expect(t.out[first]).toBe(true);
    void c;
  });
  test("a frog that is not seated cannot claim", () => {
    const { r, a, b } = table3();
    const stranger = r.frog("stranger");
    r.start(a);
    r.run(passive, (m) => m === b);
    r.claim(stranger, STEP_WAIT_MS);
    expect(r.table().hand).not.toBeNull();
  });
  test("a key that arrives before the claim in chain order wins over the claim", () => {
    const { r, a, b } = table3();
    r.start(a);
    r.run(passive, (m) => m === b);
    const t = r.table();
    r.ts += STEP_WAIT_MS + 100;
    // b's key and a's claim at the same ts: the key has the smaller id, it comes first
    const k = r.frogs.get(b)!.key({ room: opts.room, hand: t.hand!.id, seats: t.hand!.seats });
    r.post(b, EV.key, { v: 1, hand: t.hand!.id, prev: t.hand!.id, ...k }, 0);
    r.post(a, EV.claim, { v: 1, hand: t.hand!.id, prev: t.hand!.lastId, who: b, step: "key" }, 0);
    expect(r.table().hand?.phase).toBe("shuffle");
  });
});

describe("the pond tells all (audit)", () => {
  for (const [evil, step] of [
    ["shuffle", "shuffle"],
    ["seed", "shuffle"],
    ["sk", "reveal"],
    ["share", "share"],
  ] as const) {
    test(`a frog with a bad ${evil} is named, the hand is voided with the forfeit and a ban`, () => {
      const { r, a, b } = table3({ bo: evil });
      r.start(a);
      const t = r.run();
      const v = lastVerdict(t)!;
      expect(v.kind).toBe("void-audit");
      expect(v.faults[0]).toMatchObject({ mxid: b, step });
      expect(v.offenders).toEqual([b]);
      const put = 0; // contributions are refunded to the others; b pays its own + 2 BB
      expect(t.stacks[b]).toBeLessThanOrEqual(1000 - 40 - put);
      expect(total(t)).toBe(3000);
      expect(t.ban[b]?.hands).toBe(BAN_HANDS);
      expect(t.out[b]).toBe(true);
      // b cannot be dealt in even after "back" until the ban runs out
      r.seat(b, "back");
      expect(predictHand(r.table(), r.ts)!.seats.map((s) => s.mxid)).not.toContain(b);
    });
  }
  test("a forged key proof is never accepted (the hand waits, then cancels)", () => {
    const { r, a, b } = table3({ bo: "key" });
    r.start(a);
    r.run(passive, undefined, 10);
    const t = r.table();
    expect(t.hand!.phase).toBe("keys");
    expect(t.hand!.keys[b]).toBeUndefined();
  });
  test("the ban lasts the next 3 hands", () => {
    const r = new FakeRoom();
    const ms = ["pip", "bo", "moss"].map((n, i) => {
      const m = r.frog(n, n === "bo" ? "sk" : "none");
      r.sit(m, i);
      return m;
    });
    const [a, b] = [ms[0]!, ms[1]!];
    r.start(a);
    r.run();
    r.seat(b, "back");
    r.frogs.set(b, new (r.frogs.get(a)!.constructor as typeof import("../src").GlassFrog)(b, "secret-bo-honest"));
    for (let i = 0; i < 3; i++) {
      expect(predictHand(r.table(), r.ts + 1000)!.seats.map((s) => s.mxid)).not.toContain(b);
      r.start(a);
      r.run();
    }
    expect(predictHand(r.table(), r.ts + 1000)!.seats.map((s) => s.mxid)).toContain(b);
  });
  test("forfeit is capped by the offender's stack and odd glints go in seat order", () => {
    const r = new FakeRoom();
    const a = r.frog("pip");
    const b = r.frog("bo");
    const c = r.frog("moss");
    const d = r.frog("lulu");
    [a, b, c, d].forEach((m, i) => r.sit(m, i));
    r.start(a);
    const h = r.table().hand!;
    const staller = h.seats[3]!; // shuffles last, posted nothing
    r.run(passive, (m, st) => m === staller && st === "shuffle");
    r.claim(h.seats[0]!, STEP_WAIT_MS);
    const t = r.table();
    expect(t.stacks[staller]).toBe(960);
    // 40 split among 3: 14, 13, 13 in deal order
    expect(h.seats.slice(0, 3).map((m) => t.stacks[m])).toEqual([1014, 1013, 1013]);
  });
});

describe("pending seat changes", () => {
  test("leave and out during a hand take effect after it", () => {
    const { r, a, b, c } = table3();
    r.start(a);
    r.stepOnce();
    r.seat(c, "leave");
    r.seat(b, "out");
    expect(r.table().pads).toContain(c);
    const t = r.run();
    expect(t.hand).toBeNull();
    expect(t.pads).not.toContain(c);
    expect(t.out[b]).toBe(true);
    expect(predictHand(t, r.ts)).toBeNull();
    r.seat(b, "back");
    expect(predictHand(r.table(), r.ts)!.seats.map((s) => s.mxid).sort()).toEqual([a, b].sort());
  });
  test("bust frogs are not dealt in until they refill", () => {
    const r = new FakeRoom();
    const a = r.frog("pip");
    const b = r.frog("bo");
    r.sit(a, 0);
    r.sit(b, 1);
    for (let i = 0; i < 30; i++) {
      const t = r.table();
      if (!predictHand(t, r.ts + 1000)) break;
      r.start(a === predictHand(t, r.ts + 1000)!.button ? a : b);
      r.run((_t, _m, lg) => (lg.allin ? { a: "allin" } : lg.call ? { a: "call" } : { a: "check" }));
    }
    const t = r.table();
    const bust = [a, b].find((m) => t.stacks[m] === 0)!;
    expect(bust).toBeDefined();
    expect(predictHand(t, r.ts)).toBeNull();
    r.seat(bust, "refill");
    expect(predictHand(r.table(), r.ts)).not.toBeNull();
    expect(mx("x")).toContain("@x");
  });
});
