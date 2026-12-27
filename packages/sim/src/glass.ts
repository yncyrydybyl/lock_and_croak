/**
 * The glass jar: a TRANSPARENT stand-in for packages/cards with the same Protocol shape, for tests,
 * tools and the replay model. It hides nothing (the card id sits in plain sight in every
 * ciphertext) and its "proofs" are hashes anyone can forge. Never use it for room play.
 *
 * It keeps the structure of the real protocol so the fold and the audit rules can be tested:
 * keys bound to (hand, frog), shuffles derived from a committed seed and recomputed by the audit,
 * shares bound to (frog, ciphertext), and "evil" frogs that cheat in the ways the audit must catch.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import type { Card } from "./cards";
import { sha256Hex, fnv1a } from "./hash";
import type { Ct, ShareItem } from "./parse";
import type { AuditResult, Fault, FrogClient, HandCtx, Protocol, Transcript } from "./protocol";
import { rint } from "./rng";

const te = new TextEncoder();
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function b64url(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]! + B64[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]!;
  }
  return out;
}

function fromB64url(s: string): Uint8Array {
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of s) {
    buf = (buf << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/** 32 hash bytes as a 43-char value */
export const h43 = (...parts: string[]): string => b64url(sha256(te.encode(parts.join("|"))));

/** a ciphertext half that carries a card id in its first byte (glass: visible to anyone) */
function cardHalf(card: number, ...noise: string[]): string {
  const b = sha256(te.encode(noise.join("|")));
  b[0] = card;
  return b64url(b);
}
export const glassCardOf = (c2: string): number => fromB64url(c2)[0]!;

export function glassInitialDeck(): Ct[] {
  return Array.from({ length: 52 }, (_, i) => [h43("o", String(i)), cardHalf(i, "o2", String(i))] as Ct);
}

export const glassCommit = (hand: string, mxid: string, seed: string) => sha256Hex("lock_and_croak/v1/commit" + "|" + hand + "|" + mxid + "|" + seed);

function glassPerm(hand: string, mxid: string, seed: string): number[] {
  const st = { rng: fnv1a(seed + "|" + hand + "|" + mxid) | 0 };
  const p = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = rint(st, i + 1);
    [p[i], p[j]] = [p[j]!, p[i]!];
  }
  return p;
}

export function glassShuffle(hand: string, mxid: string, seed: string, deckIn: readonly Ct[]): Ct[] {
  const perm = glassPerm(hand, mxid, seed);
  return perm.map((from, k) => {
    const [c1, c2] = deckIn[from]!;
    return [h43("m", c1, seed, String(k)), cardHalf(glassCardOf(c2), "m2", c2, seed, String(k))] as Ct;
  });
}

const pkOf = (sk: string) => h43("pk", sk);
const keyProof = (hand: string, mxid: string, pk: string) => ({ R: h43("R", hand, mxid, pk), z: h43("z", hand, mxid, pk) });
const shareD = (sk: string, c1: string) => h43("d", sk, c1);
const shareProof = (hand: string, mxid: string, k: number, pk: string, c1: string, d: string) => ({
  c: h43("c", hand, mxid, String(k), pk, c1, d),
  z: h43("zz", hand, mxid, String(k), pk, c1, d),
});

/** The transparent Protocol. `pks` is learned from the transcript or the fold's keys. */
export class GlassProtocol implements Protocol {
  initialDeck(): Ct[] {
    return glassInitialDeck();
  }
  checkKey(ctx: HandCtx, mxid: string, pk: string, proof: { R: string; z: string }): boolean {
    const p = keyProof(ctx.hand, mxid, pk);
    return p.R === proof.R && p.z === proof.z;
  }
  checkDeck(_ctx: HandCtx, _mxid: string, deck: readonly Ct[]): boolean {
    return deck.length === 52;
  }
  /**
   * The glass share check cannot see sk; it checks the proof binding (hand, frog, position, pk,
   * C1, d). A share with a d that does not belong to the frog's key passes here, exactly like a
   * forged share would need a forged proof in the real protocol, and is then caught by the audit
   * (which knows sk). Tests use `evil: "share"` for that path.
   */
  checkShare(ctx: HandCtx, mxid: string, pk: string, ct: Ct, s: ShareItem): boolean {
    const p = shareProof(ctx.hand, mxid, s.k, pk, ct[0], s.d);
    return p.c === s.c && p.z === s.z;
  }
  open(ctx: HandCtx, ct: Ct, ds: readonly string[]): Card | null {
    if (ds.length !== ctx.seats.length) return null;
    const c = glassCardOf(ct[1]);
    return c < 52 ? c : null;
  }
  audit(t: Transcript): AuditResult {
    const faults: Fault[] = [];
    const pk: Record<string, string> = {};
    for (const k of t.keys) pk[k.mxid] = k.pk;
    const rev: Record<string, { sk: string; seed: string }> = {};
    for (const r of t.reveals) rev[r.mxid] = r;
    let deck = glassInitialDeck();
    for (const s of t.shuffles) {
      const r = rev[s.mxid];
      if (!r) faults.push({ mxid: s.mxid, step: "reveal", reason: "missing" });
      else if (glassCommit(t.hand, s.mxid, r.seed) !== s.commit) faults.push({ mxid: s.mxid, step: "shuffle", reason: "bad-seed" });
      else {
        const want = glassShuffle(t.hand, s.mxid, r.seed, deck);
        if (want.some((ct, i) => ct[0] !== s.deck[i]![0] || ct[1] !== s.deck[i]![1]))
          faults.push({ mxid: s.mxid, step: "shuffle", reason: "bad-shuffle" });
      }
      deck = s.deck;
    }
    for (const m of t.seats) {
      const r = rev[m];
      if (r && pk[m] && pkOf(r.sk) !== pk[m]) faults.push({ mxid: m, step: "reveal", reason: "bad-key" });
    }
    for (const sh of t.shares) {
      const r = rev[sh.mxid];
      if (!r) continue;
      for (const s of sh.shares) {
        const ct = deck[s.k];
        if (!ct || shareD(r.sk, ct[0]) !== s.d) {
          faults.push({ mxid: sh.mxid, step: "share", reason: "bad-share" });
          break;
        }
      }
    }
    const cards = deck.map((ct) => {
      const c = glassCardOf(ct[1]);
      return c < 52 ? c : null;
    });
    if (faults.length === 0 && (cards.some((c) => c === null) || new Set(cards).size !== 52))
      faults.push({ mxid: t.shuffles[t.shuffles.length - 1]?.mxid ?? t.seats[0]!, step: "shuffle", reason: "bad-card" });
    return { ok: faults.length === 0, faults, cards };
  }
}

export type Evil = "none" | "shuffle" | "sk" | "seed" | "share" | "key";

/**
 * The client side of one glass frog for one hand (the same duties a packages/cards client has).
 * All values derive from `secret` so tests are reproducible.
 */
export class GlassFrog implements FrogClient {
  constructor(
    readonly mxid: string,
    readonly secret: string,
    readonly evil: Evil = "none",
  ) {}
  sk(hand: string) {
    return h43("sk", this.secret, hand);
  }
  seed(hand: string) {
    return h43("seed", this.secret, hand);
  }
  key(ctx: HandCtx) {
    const pk = pkOf(this.sk(ctx.hand));
    const proof = keyProof(ctx.hand, this.mxid, pk);
    if (this.evil === "key") proof.z = h43("forged", this.secret);
    return { pk, proof };
  }
  shuffle(ctx: HandCtx, deckIn: readonly Ct[]) {
    const seed = this.seed(ctx.hand);
    const deck = glassShuffle(ctx.hand, this.mxid, seed, deckIn);
    if (this.evil === "shuffle") {
      // stack the jar: two aces of spades
      const ace = 3 * 13 + 12;
      deck[0] = [deck[0]![0], cardHalf(ace, "evil", this.secret)];
    }
    return { deck, commit: glassCommit(ctx.hand, this.mxid, seed) };
  }
  shares(ctx: HandCtx, deck: readonly Ct[], positions: readonly number[]): ShareItem[] {
    const sk = this.sk(ctx.hand);
    const pk = pkOf(sk);
    return positions.map((k) => {
      const c1 = deck[k]![0];
      const d = this.evil === "share" ? h43("wrong", sk, c1) : shareD(sk, c1);
      return { k, d, ...shareProof(ctx.hand, this.mxid, k, pk, c1, d) };
    });
  }
  reveal(ctx: HandCtx) {
    return {
      sk: this.evil === "sk" ? h43("not-my-key", this.secret) : this.sk(ctx.hand),
      seed: this.evil === "seed" ? h43("other-seed", this.secret) : this.seed(ctx.hand),
    };
  }
  /** own hole card (glass: anyone could read it, the other shares are not even needed) */
  peek(_ctx: HandCtx, deck: readonly Ct[], k: number, _otherDs: readonly string[]): Card | null {
    const c = glassCardOf(deck[k]![1]);
    return c < 52 ? c : null;
  }
}

