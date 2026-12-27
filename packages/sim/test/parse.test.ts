import { describe, expect, test } from "vitest";
import {
  EV,
  MAX_EVENT_BYTES,
  parseAct,
  parseChain,
  parseClaim,
  parseHand,
  parseHello,
  parseKey,
  parseReveal,
  parseSeat,
  parseShare,
  parseShuffle,
  glassInitialDeck,
} from "../src";

const B = "A".repeat(43);
const H = "a".repeat(64);
const ref = { v: 1, hand: "$hand", prev: "$prev" };

describe("parse", () => {
  test("seat", () => {
    expect(parseSeat({ v: 1, act: "sit", pad: 3 })).toEqual({ act: "sit", pad: 3 });
    expect(parseSeat({ v: 1, act: "sit", pad: 6 })).toBeNull();
    expect(parseSeat({ v: 1, act: "sit" })).toBeNull();
    expect(parseSeat({ v: 1, act: "leave", pad: 1 })).toBeNull();
    expect(parseSeat({ v: 1, act: "dance" })).toBeNull();
    expect(parseSeat({ v: 2, act: "back" })).toBeNull();
    expect(parseSeat({ act: "back" })).toBeNull();
  });
  test("hand", () => {
    const ok = { v: 1, prev: "$p", prevHand: "genesis", button: "@a:x", seats: [{ mxid: "@b:x", stack: 5 }, { mxid: "@a:x", stack: 1000 }], blinds: [10, 20] };
    expect(parseHand(ok)).not.toBeNull();
    expect(parseHand({ ...ok, prevHand: H })).not.toBeNull();
    expect(parseHand({ ...ok, prevHand: "nope" })).toBeNull();
    expect(parseHand({ ...ok, button: "@c:x" })).toBeNull();
    expect(parseHand({ ...ok, seats: [ok.seats[0]] })).toBeNull();
    expect(parseHand({ ...ok, seats: [ok.seats[0], ok.seats[0]] })).toBeNull();
    expect(parseHand({ ...ok, seats: [{ mxid: "@b:x", stack: 0 }, ok.seats[1]] })).toBeNull();
    expect(parseHand({ ...ok, seats: Array.from({ length: 7 }, (_, i) => ({ mxid: `@f${i}:x`, stack: 1 })) })).toBeNull();
    expect(parseHand({ ...ok, blinds: [10] })).toBeNull();
    expect(parseHand({ ...ok, seats: [{ mxid: "bob", stack: 5 }, ok.seats[1]] })).toBeNull();
  });
  test("key, reveal, claim", () => {
    expect(parseKey({ ...ref, pk: B, proof: { R: B, z: B } })).not.toBeNull();
    expect(parseKey({ ...ref, pk: B + "=", proof: { R: B, z: B } })).toBeNull();
    expect(parseKey({ ...ref, pk: B, proof: { R: B } })).toBeNull();
    expect(parseKey({ v: 1, prev: "$p", pk: B, proof: { R: B, z: B } })).toBeNull();
    expect(parseReveal({ ...ref, sk: B, seed: B })).not.toBeNull();
    expect(parseReveal({ ...ref, sk: B, seed: "x" })).toBeNull();
    expect(parseClaim({ ...ref, who: "@a:x", step: "act" })).not.toBeNull();
    expect(parseClaim({ ...ref, who: "@a:x", step: "nap" })).toBeNull();
    expect(parseHello({ v: 1 })).toEqual({ v: 1 });
    expect(parseHello({ v: 1, pad: "x".repeat(300) })).toBeNull();
  });
  test("shuffle: exactly 52 well-formed ciphertexts, about 4.6 KB", () => {
    const deck = glassInitialDeck();
    const c = { ...ref, deck, commit: H };
    expect(parseShuffle(c)).not.toBeNull();
    const size = JSON.stringify(c).length;
    expect(size).toBeGreaterThan(4400);
    expect(size).toBeLessThan(MAX_EVENT_BYTES);
    expect(parseShuffle({ ...c, deck: deck.slice(1) })).toBeNull();
    expect(parseShuffle({ ...c, deck: [...deck.slice(1), [B]] })).toBeNull();
    expect(parseShuffle({ ...c, commit: "A".repeat(64) })).toBeNull();
  });
  test("share: 1..10 items, unique positions", () => {
    const s = { k: 4, d: B, c: B, z: B };
    expect(parseShare({ ...ref, street: "flop", shares: [s] })).not.toBeNull();
    expect(parseShare({ ...ref, street: "flop", shares: [] })).toBeNull();
    expect(parseShare({ ...ref, street: "flop", shares: [s, s] })).toBeNull();
    expect(parseShare({ ...ref, street: "fourth", shares: [s] })).toBeNull();
    expect(parseShare({ ...ref, street: "hole", shares: Array.from({ length: 11 }, (_, k) => ({ ...s, k })) })).toBeNull();
    expect(parseShare({ ...ref, street: "hole", shares: [{ ...s, k: 52 }] })).toBeNull();
  });
  test("act", () => {
    expect(parseAct({ ...ref, seq: 0, a: "fold" })).toEqual({ hand: "$hand", prev: "$prev", seq: 0, a: "fold" });
    expect(parseAct({ ...ref, seq: 2, a: "raise", to: 60 })).toMatchObject({ to: 60 });
    expect(parseAct({ ...ref, seq: 2, a: "raise", to: 6.5 })).toBeNull();
    expect(parseAct({ ...ref, seq: -1, a: "fold" })).toBeNull();
    expect(parseAct({ ...ref, seq: 1, a: "shove" })).toBeNull();
  });
  test("oversized events are dropped", () => {
    expect(parseSeat({ v: 1, act: "back", pad2: "x".repeat(MAX_EVENT_BYTES) })).toBeNull();
  });
  test("parseChain checks the envelope", () => {
    const e = { type: EV.seat, sender: "@a:x", content: { v: 1, act: "back" }, event_id: "$1", ts: 5 };
    expect(parseChain(e)).not.toBeNull();
    expect(parseChain({ ...e, state_key: "" })).toBeNull();
    expect(parseChain({ ...e, sender: "a" })).toBeNull();
    expect(parseChain({ ...e, ts: -1 })).toBeNull();
    expect(parseChain({ ...e, type: "m.room.message" })).toBeNull();
    expect(parseChain({ ...e, event_id: "$" + "x".repeat(300) })).toBeNull();
  });
});
