import { describe, expect, test } from "vitest";
import {
  type RoomCache,
  buildDigest,
  byteSize,
  compact,
  emptyCache,
  foldTable,
  mergeDigest,
  newFrog,
  parseDigest,
  predictHand,
  rebase,
  responderDelay,
  stateHash,
} from "../src";
import { FakeRoom, mx, opts } from "./harness";

function played(hands: number, n = 3) {
  const r = new FakeRoom();
  const ms = ["pip", "bo", "moss", "lulu", "fennel", "dot"].slice(0, n).map((x, i) => {
    const m = r.frog(x);
    r.sit(m, i);
    return m;
  });
  for (let h = 0; h < hands; h++) {
    const t0 = r.table();
    const s = ms.find((m) => predictHand(t0, r.ts + 1000)?.seats.some((x) => x.mxid === m))!;
    r.start(s);
    r.run();
  }
  return { r, ms };
}

// verdict lists differ by design (a base drops them); verdictHash still pins the last one
const comparable = (t: ReturnType<typeof foldTable>) => ({ ...t, verdicts: [] });

describe("rebase", () => {
  test("folding the kept history from the base gives the same table", () => {
    const { r } = played(5);
    const full = r.table();
    for (const keep of [0, 1, 2]) {
      const rb = rebase(null, r.events, opts, keep);
      const t = foldTable(rb.events, opts, rb.base);
      expect(stateHash(comparable(t))).toBe(stateHash(comparable(full)));
      expect(t.hands).toBe(5);
    }
  });
  test("a running hand is always kept whole", () => {
    const { r, ms } = played(2);
    r.start(ms[0]!);
    for (let i = 0; i < 7; i++) r.stepOnce();
    const rb = rebase(null, r.events, opts, 0);
    const t = foldTable(rb.events, opts, rb.base);
    expect(t.hand?.id).toBe(r.table().hand?.id);
    expect(stateHash(t.hand)).toBe(stateHash(r.table().hand));
  });
});

describe("digest", () => {
  test("build, survive JSON, parse, and a newcomer folds to the same table", () => {
    const { r, ms } = played(4, 4);
    const frogs = Object.fromEntries(ms.map((m, i) => [m, newFrog(100 + i)]));
    const d = buildDigest({ base: null, events: r.events, frogs, gallery: [] }, opts, "$hello");
    expect(byteSize(d)).toBeLessThanOrEqual(60_000);
    const p = parseDigest(JSON.parse(JSON.stringify(d)))!;
    expect(p).not.toBeNull();
    expect(p.re).toBe("$hello");
    expect(Object.keys(p.frogs)).toHaveLength(4);
    const t = foldTable(p.events, opts, p.base ?? undefined);
    expect(stateHash(comparable(t))).toBe(stateHash(comparable(r.table())));
  });
  test("a 6-frog running hand still fits (big shuffles drop older hands)", () => {
    const { r, ms } = played(2, 6);
    r.start(ms.find((m) => predictHand(r.table(), r.ts + 1000)!.seats.some((s) => s.mxid === m))!);
    for (let i = 0; i < 20; i++) r.stepOnce();
    const d = buildDigest({ base: null, events: r.events, frogs: {}, gallery: [] }, opts);
    expect(byteSize(d)).toBeLessThanOrEqual(60_000);
    const t = foldTable(d.events, opts, d.base ?? undefined);
    expect(t.hand?.id).toBe(r.table().hand?.id);
  });
  test("parseDigest rejects malformed or oversized digests and drops bad parts", () => {
    const { r } = played(1);
    const d = JSON.parse(JSON.stringify(buildDigest({ base: null, events: r.events, frogs: {}, gallery: [] }, opts)));
    expect(parseDigest({ ...d, v: 2 })).toBeNull();
    expect(parseDigest({ ...d, base: { ...d.base, stacks: { "not-a-mxid": 5 } } })).toBeNull();
    expect(parseDigest({ ...d, base: { ...d.base, hand: {} } })).toBeNull();
    expect(parseDigest({ ...d, base: { ...d.base, pads: [mx("a"), mx("a"), null, null, null, null] } })).toBeNull();
    expect(parseDigest({ ...d, events: [...d.events, { type: "m.room.message", sender: mx("x"), content: {}, event_id: "$x", ts: 1 }] })!.events).toHaveLength(d.events.length);
    expect(parseDigest({ ...d, frogs: { [mx("x")]: { v: 1 } } })!.frogs).toEqual({});
    expect(parseDigest({ ...d, junk: "x".repeat(70_000) })).toBeNull();
    expect(parseDigest(null)).toBeNull();
  });
});

describe("merge", () => {
  test("add-only and idempotent", () => {
    const { r, ms } = played(3);
    const frogs = { [ms[0]!]: newFrog(5), [ms[1]!]: newFrog(5) };
    const d = buildDigest({ base: null, events: r.events, frogs, gallery: [] }, opts);
    const me = ms[2]!;
    const m1 = mergeDigest(emptyCache(), d, me, opts);
    expect(m1.events).toBe(d.events.length);
    const m2 = mergeDigest(m1.cache, d, me, opts);
    expect(m2.events).toBe(0);
    expect(m2.frogs).toBe(0);
    expect(stateHash(m2.cache)).toBe(stateHash(m1.cache));
    const t = foldTable(m2.cache.events, opts, m2.cache.base ?? undefined);
    expect(t.hands).toBe(3);
  });
  test("frogs: newer ts wins, your own frog only when you have none", () => {
    const me = mx("me");
    const other = mx("other");
    const local: RoomCache = { ...emptyCache(), frogs: { [me]: { ...newFrog(1), xp: 5 }, [other]: newFrog(10) } };
    const d = { v: 1 as const, base: null, events: [], gallery: [], frogs: { [me]: { ...newFrog(99), xp: 999 }, [other]: { ...newFrog(20), xp: 7 } } };
    const m = mergeDigest(local, d, me, opts);
    expect(m.cache.frogs[me]!.xp).toBe(5);
    expect(m.cache.frogs[other]!.xp).toBe(7);
    const older = { ...d, frogs: { [other]: { ...newFrog(15), xp: 1 } } };
    expect(mergeDigest(m.cache, older, me, opts).cache.frogs[other]!.xp).toBe(7);
  });
  test("the base that reaches furthest wins, whatever order digests arrive in", () => {
    const { r } = played(4);
    const all = r.events;
    const old = buildDigest({ base: null, events: all.slice(0, Math.floor(all.length / 2)), frogs: {}, gallery: [] }, opts);
    const fresh = buildDigest({ base: null, events: all, frogs: {}, gallery: [] }, opts);
    const me = mx("newbie");
    const a = mergeDigest(mergeDigest(emptyCache(), old, me, opts).cache, fresh, me, opts).cache;
    const b = mergeDigest(mergeDigest(emptyCache(), fresh, me, opts).cache, old, me, opts).cache;
    const ta = foldTable(a.events, opts, a.base ?? undefined);
    const tb = foldTable(b.events, opts, b.base ?? undefined);
    expect(ta.hands).toBe(4);
    expect(stateHash(comparable(ta))).toBe(stateHash(comparable(tb)));
  });
  test("compact keeps the table and drops old events", () => {
    const { r } = played(6);
    const c = compact({ ...emptyCache(), events: r.events }, opts, 50);
    expect(c.events.length).toBeLessThan(r.events.length);
    const t = foldTable(c.events, opts, c.base ?? undefined);
    expect(stateHash(comparable(t))).toBe(stateHash(comparable(r.table())));
  });
});

test("responder delay ranks by user id, nobody above rank 4", () => {
  const peers = ["@a:x", "@b:x", "@c:x", "@d:x", "@e:x", "@f:x"];
  expect(responderDelay("@a:x", peers, 0)).toBe(500);
  expect(responderDelay("@c:x", peers, 0)).toBe(5500);
  expect(responderDelay("@f:x", peers, 0)).toBeNull();
});
