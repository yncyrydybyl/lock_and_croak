import { describe, expect, test } from "vitest";
import { type Ct, type FoldOptions, type Transcript, foldTable, lastVerdict, memoProtocol, transcript } from "@lockcroak/sim";
import {
  CardsFrog, CardsProtocol, G, L, O, aggregateKeys, applyShuffle, b64, bigToLe32, cardOf, cardPoints, commitOf, computeShare,
  decodeDeck, decodePt, decodeSc, encodeDeck, encodePt, encodeSc, keygen, mask, openDeck, proveKey, seedOf, shuffleParams, unmask,
  verifyHand, verifyKey, verifyShare,
} from "../src";
import { FakeRoom, mx } from "../../sim/test/harness";

const ROOM = "!pond:example.org";
const CTX = { room: ROOM, hand: "$hand1", seats: [mx("pip"), mx("bo"), mx("moss")] };
const proto = new CardsProtocol();
const opts: FoldOptions = { room: ROOM, protocol: memoProtocol(proto) };

function cardsRoom() {
  return new FakeRoom(opts, (m, s, e) => new CardsFrog(m, s, e));
}
function table3(evil: Record<string, "shuffle" | "sk" | "seed" | "share" | "key"> = {}) {
  const r = cardsRoom();
  const [a, b, c] = ["pip", "bo", "moss"].map((n) => r.frog(n, evil[n] ?? "none"));
  r.sit(a!, 0);
  r.sit(b!, 2);
  r.sit(c!, 4);
  return { r, a: a!, b: b!, c: c! };
}

describe("encodings", () => {
  test("points and scalars round trip; non-canonical scalars, bad points and the identity are refused", () => {
    const p = G.multiply(12345n);
    expect(decodePt(encodePt(p))!.equals(p)).toBe(true);
    expect(decodeSc(encodeSc(777n))).toBe(777n);
    expect(decodeSc(b64(bigToLe32(L)))).toBeNull(); // = order
    expect(decodeSc(b64(bigToLe32(L + 5n)))).toBeNull();
    expect(decodeSc(b64(new Uint8Array(32).fill(255)))).toBeNull();
    expect(decodePt(encodePt(O))).toBeNull();
    expect(decodePt(encodePt(O), true)!.is0()).toBe(true);
    expect(decodePt(b64(new Uint8Array(32).fill(255)))).toBeNull();
    expect(decodePt("x".repeat(42))).toBeNull();
    // a stray low bit in the last char is not canonical base64url
    const s = encodePt(p);
    const last = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".indexOf(s[42]!);
    expect(decodePt(s.slice(0, 42) + "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[last ^ 1])).toBeNull();
  });
  test("52 distinct fixed card points, mapped back to their index", () => {
    const pts = cardPoints();
    expect(new Set(pts.map(encodePt)).size).toBe(52);
    pts.forEach((m, i) => expect(cardOf(m)).toBe(i));
    expect(cardOf(G)).toBeNull();
    expect(openDeck()).toHaveLength(52);
  });
});

describe("keys (Schnorr)", () => {
  const sk = keygen("secret-pip", CTX.hand);
  const k = proveKey(CTX, mx("pip"), sk);
  test("round trip", () => {
    expect(verifyKey(CTX, mx("pip"), k.pk, k.proof)).toBe(true);
  });
  test("a proof replayed by another frog, in another hand or another room is refused", () => {
    expect(verifyKey(CTX, mx("bo"), k.pk, k.proof)).toBe(false);
    expect(verifyKey({ ...CTX, hand: "$hand2" }, mx("pip"), k.pk, k.proof)).toBe(false);
    expect(verifyKey({ ...CTX, room: "!other:x" }, mx("pip"), k.pk, k.proof)).toBe(false);
  });
  test("a forged z, a non-canonical z, a wrong pk or identity points are refused", () => {
    expect(verifyKey(CTX, mx("pip"), k.pk, { ...k.proof, z: encodeSc(decodeSc(k.proof.z)! + 1n) })).toBe(false);
    expect(verifyKey(CTX, mx("pip"), k.pk, { ...k.proof, z: b64(bigToLe32(decodeSc(k.proof.z)! + L)) })).toBe(false);
    expect(verifyKey(CTX, mx("pip"), encodePt(G.multiply(5n)), k.proof)).toBe(false);
    expect(verifyKey(CTX, mx("pip"), encodePt(O), k.proof)).toBe(false);
    expect(verifyKey(CTX, mx("pip"), k.pk, { ...k.proof, R: encodePt(O) })).toBe(false);
  });
  test("a rogue key (pk chosen as X - others) has no valid proof", () => {
    const other = G.multiply(keygen("secret-bo", CTX.hand));
    const rogue = encodePt(G.multiply(99n).subtract(other));
    expect(verifyKey(CTX, mx("pip"), rogue, k.proof)).toBe(false);
  });
});

describe("ElGamal, shares (Chaum-Pedersen)", () => {
  const sks = ["a", "b", "c"].map((s) => keygen(s, CTX.hand));
  const PK = aggregateKeys(sks.map((x) => encodePt(G.multiply(x))))!;
  const ct = mask(cardPoints()[7]!, 4242n, PK);
  const c1 = encodePt(ct[0]);
  test("every share opens the card; missing one does not", () => {
    const ds = sks.map((x) => ct[0].multiply(x));
    expect(cardOf(unmask(ct, ds))).toBe(7);
    expect(cardOf(unmask(ct, ds.slice(1)))).toBeNull();
  });
  test("share round trip, and forged or replayed shares are refused", () => {
    const pk = encodePt(G.multiply(sks[0]!));
    const s = computeShare(CTX, mx("pip"), 3, sks[0]!, c1);
    expect(verifyShare(CTX, mx("pip"), pk, c1, s)).toBe(true);
    // another position, frog, hand
    expect(verifyShare(CTX, mx("pip"), pk, c1, { ...s, k: 4 })).toBe(false);
    expect(verifyShare(CTX, mx("bo"), pk, c1, s)).toBe(false);
    expect(verifyShare({ ...CTX, hand: "$h2" }, mx("pip"), pk, c1, s)).toBe(false);
    // another ciphertext
    expect(verifyShare(CTX, mx("pip"), pk, encodePt(ct[0].add(G)), s)).toBe(false);
    // a wrong d with the old proof
    expect(verifyShare(CTX, mx("pip"), pk, c1, { ...s, d: encodePt(ct[0].multiply(5n)) })).toBe(false);
    // a share made with another key, claimed for this pk
    const wrong = computeShare(CTX, mx("pip"), 3, sks[1]!, c1);
    expect(verifyShare(CTX, mx("pip"), pk, c1, wrong)).toBe(false);
    // non-canonical z, identity d, identity C1
    expect(verifyShare(CTX, mx("pip"), pk, c1, { ...s, z: b64(bigToLe32(decodeSc(s.z)! + L)) })).toBe(false);
    expect(verifyShare(CTX, mx("pip"), pk, c1, { ...s, d: encodePt(O) })).toBe(false);
    expect(verifyShare(CTX, mx("pip"), pk, encodePt(O), s)).toBe(false);
  });
  test("a wrong joint key does not open", () => {
    const badPK = PK.add(G);
    const ct2 = mask(cardPoints()[9]!, 77n, badPK);
    expect(cardOf(unmask(ct2, sks.map((x) => ct2[0].multiply(x))))).toBeNull();
  });
});

describe("shuffle", () => {
  test("the recompute from the seed is exact and the deck is a permutation of the cards", () => {
    const sks = [11n, 22n, 33n];
    const PK = aggregateKeys(sks.map((x) => encodePt(G.multiply(x))))!;
    const seed = seedOf("s", CTX.hand);
    const p = shuffleParams(CTX.hand, mx("pip"), seed)!;
    expect(new Set(p.perm).size).toBe(52);
    const deck = encodeDeck(applyShuffle(decodeDeck(openDeck(), true)!, p, PK, true));
    const again = encodeDeck(applyShuffle(decodeDeck(openDeck(), true)!, shuffleParams(CTX.hand, mx("pip"), seed)!, PK, false));
    expect(again).toEqual(deck);
    const total = 66n;
    const cards = decodeDeck(deck)!.map((ct) => cardOf(unmask(ct, [ct[0].multiply(total)])));
    expect(cards).toEqual(p.perm);
    // nothing in the deck reveals a card point
    expect(deck.some(([, c2]) => cardOf(decodePt(c2)!) !== null)).toBe(false);
    expect(commitOf(CTX.hand, mx("pip"), seed)).toMatch(/^[0-9a-f]{64}$/);
  });
  test("a posted deck with an identity C1 (an unmasked card) or a bad point is refused", () => {
    expect(proto.checkDeck(CTX, mx("pip"), openDeck())).toBe(false);
    const sks = [11n];
    const PK = G.multiply(sks[0]!);
    const deck = encodeDeck(applyShuffle(decodeDeck(openDeck(), true)!, shuffleParams("$h", "@a:x", seedOf("x", "$h"))!, PK, false));
    expect(proto.checkDeck(CTX, mx("pip"), deck)).toBe(true);
    const bad = deck.slice() as Ct[];
    bad[5] = [bad[5]![0], b64(new Uint8Array(32).fill(255))];
    expect(proto.checkDeck(CTX, mx("pip"), bad)).toBe(false);
    expect(proto.checkDeck(CTX, mx("pip"), deck.slice(0, 51))).toBe(false);
  });
});

describe("room play on the real jar", () => {
  test("three frogs play to the audit with every lock green; hole cards open only for their owner", () => {
    const { r, a, b } = table3();
    r.start(a);
    // run until the betting starts: hole shares are in
    for (let i = 0; i < 50 && r.table().hand?.phase !== "bet"; i++) r.stepOnce();
    const t0 = r.table();
    const h = t0.hand!;
    // nobody can open b's hole cards from the posted shares alone (b's own share is missing)
    const bi = h.seats.indexOf(b);
    const ds = Object.values(h.shares.hole!).flatMap((e) => e.shares.filter((s) => s.k === 2 * bi).map((s) => s.d));
    expect(ds).toHaveLength(2);
    const deck = h.shuffles[2]!.deck;
    expect(proto.open({ room: ROOM, hand: h.id, seats: h.seats }, deck[2 * bi]!, ds)).toBeNull();
    const t = r.run();
    const v = lastVerdict(t)!;
    expect(v.kind).toBe("ok");
    expect(v.cards).toHaveLength(52);
    expect(new Set(v.cards).size).toBe(52);
    expect(Object.values(t.stacks).reduce((x, y) => x + y, 0)).toBe(3000);
  });
  for (const [evil, step] of [
    ["shuffle", "shuffle"],
    ["seed", "shuffle"],
    ["sk", "reveal"],
  ] as const) {
    test(`a frog with a bad ${evil} is named by verifyHand with the right step`, () => {
      const { r, a, b } = table3({ bo: evil });
      r.start(a);
      const t = r.run();
      const v = lastVerdict(t)!;
      expect(v.kind).toBe("void-audit");
      expect(v.faults[0]).toMatchObject({ mxid: b, step });
      expect(v.offenders).toEqual([b]);
    });
  }
  test("a forged share is refused at once (never reaches the table)", () => {
    const { r, a, b } = table3({ bo: "share" });
    r.start(a);
    r.run(undefined, undefined, 60);
    const h = r.table().hand!;
    expect(h.phase).toBe("hole");
    expect(h.shares.hole?.[b]).toBeUndefined();
  });
  test("a forged key proof is never accepted", () => {
    const { r, a, b } = table3({ bo: "key" });
    r.start(a);
    r.run(undefined, undefined, 10);
    expect(r.table().hand!.keys[b]).toBeUndefined();
  });
  test("verifyHand names a swapped ciphertext and a tampered share in the transcript", () => {
    const { r, a, b } = table3();
    r.start(a);
    const t = r.run();
    expect(lastVerdict(t)!.kind).toBe("ok");
    // rebuild the transcript of the finished hand from the events
    const h = foldUntilReveal(r);
    const tr = transcript(ROOM, h);
    expect(verifyHand(tr).ok).toBe(true);
    // swap two ciphertexts in bo's posted deck
    const bi = tr.shuffles.findIndex((s) => s.mxid === b);
    const sw: Transcript = structuredClone(tr);
    const dk = sw.shuffles[bi]!.deck;
    [dk[0], dk[1]] = [dk[1]!, dk[0]!];
    expect(verifyHand(sw).faults[0]).toMatchObject({ mxid: b, step: "shuffle", reason: "bad-shuffle" });
    // replace bo's d with another frog's
    const sh: Transcript = structuredClone(tr);
    const mine = sh.shares.find((s) => s.mxid === b)!;
    const other = sh.shares.find((s) => s.mxid !== b && s.street === mine.street)!;
    mine.shares[0] = { ...mine.shares[0]!, d: other.shares[0]!.d };
    expect(verifyHand(sh).faults.some((f) => f.mxid === b && f.step === "share")).toBe(true);
    // a wrong revealed sk
    const sk: Transcript = structuredClone(tr);
    sk.reveals.find((x) => x.mxid === b)!.sk = encodeSc(5n);
    expect(verifyHand(sk).faults[0]).toMatchObject({ mxid: b, step: "reveal", reason: "bad-key" });
  });
});

/** the finished hand with every reveal: fold up to the last reveal, then add it by hand */
function foldUntilReveal(r: FakeRoom) {
  const evs = r.events;
  for (let n = evs.length - 1; n > 0; n--) {
    const h = foldTable(evs.slice(0, n), opts).hand;
    if (h && h.phase === "reveal" && h.seats.filter((m) => h.reveals[m]).length === h.seats.length - 1) {
      const last = evs[n]!;
      const c = last.content as { sk: string; seed: string };
      h.reveals[last.sender] = { id: last.event_id, ts: last.ts, sk: c.sk, seed: c.seed };
      return h;
    }
  }
  throw new Error("no reveal phase found");
}

describe("benchmark (soft)", () => {
  test("one 52-card shuffle + its audit recompute, and a 10-card share batch", () => {
    const sks = [1n, 2n, 3n, 4n, 5n, 6n].map((x) => keygen(String(x), "$h"));
    const pks = sks.map((x) => encodePt(G.multiply(x)));
    const ctx = { room: ROOM, hand: "$h", seats: pks.map((_, i) => `@f${i}:x`), pks };
    const f = new CardsFrog("@f0:x", "bench");
    const t0 = performance.now();
    const s = f.shuffle(ctx, openDeck());
    const t1 = performance.now();
    const PK = aggregateKeys(pks)!;
    const again = encodeDeck(applyShuffle(decodeDeck(openDeck(), true)!, shuffleParams("$h", "@f0:x", f.seed("$h"))!, PK, false));
    const t2 = performance.now();
    expect(again).toEqual(s.deck);
    const sh = new CardsFrog("@f1:x", "bench1").shares(ctx, s.deck, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const t3 = performance.now();
    expect(sh).toHaveLength(10);
    const report = { shuffleMs: Math.round(t1 - t0), auditMs: Math.round(t2 - t1), shares10Ms: Math.round(t3 - t2) };
    console.log("cards benchmark", report);
    // generous bounds on a desktop CPU (GAME.md targets 1.5 s / 0.5 s on a throttled profile)
    expect(report.shuffleMs + report.auditMs).toBeLessThan(1500);
    expect(report.shares10Ms).toBeLessThan(500);
  });
});

void O;
