/**
 * The seam between the table fold (this package) and the card cryptography (packages/cards).
 * The fold never does crypto itself; it asks a Protocol. packages/cards provides the real one
 * (ristretto255, Schnorr, Chaum-Pedersen, commit-and-reveal shuffle audit). `glass.ts` provides a
 * transparent stand-in with the same shape for tests and tools (it hides nothing).
 */
import type { Card } from "./cards";
import type { ClaimStep, Ct, ShareItem, ShareStreet } from "./parse";
import { sha256Hex } from "./hash";

export interface HandCtx {
  room: string;
  /** hand id (event id of the hand start) */
  hand: string;
  /** deal order */
  seats: readonly string[];
  /** every frog's public key in deal order, once all keys are in (the shuffle re-encrypts under their sum) */
  pks?: readonly string[];
}

export interface Fault {
  mxid: string;
  step: ClaimStep | "audit";
  /** stable reason code for i18n: "bad-key" | "bad-shuffle" | "bad-share" | "bad-seed" | "bad-card" | ... */
  reason: string;
}

export interface Transcript {
  room: string;
  hand: string;
  seats: string[];
  keys: { mxid: string; pk: string; proof: { R: string; z: string } }[];
  /** in deal order; shuffles[i].deck is the deck after frog i shook the jar */
  shuffles: { mxid: string; deck: Ct[]; commit: string }[];
  shares: { mxid: string; street: ShareStreet; shares: ShareItem[] }[];
  reveals: { mxid: string; sk: string; seed: string }[];
}

export interface AuditResult {
  ok: boolean;
  /** first fault in chain order first */
  faults: Fault[];
  /** the final deck decrypted with all revealed keys (position -> card), when possible */
  cards?: (Card | null)[];
}

export interface Protocol {
  /** the open, unshuffled deck every hand starts from (input of the first shuffle) */
  initialDeck(): Ct[];
  /** Schnorr proof of knowledge of the key */
  checkKey(ctx: HandCtx, mxid: string, pk: string, proof: { R: string; z: string }): boolean;
  /** cheap structural check of a posted deck (valid points); the shuffle itself is audited later */
  checkDeck(ctx: HandCtx, mxid: string, deck: readonly Ct[]): boolean;
  /** Chaum-Pedersen proof that share.d = sk * ct.C1 for the frog's pk */
  checkShare(ctx: HandCtx, mxid: string, pk: string, ct: Ct, share: ShareItem): boolean;
  /** combine every frog's share for one position into a card, null when it is not a card */
  open(ctx: HandCtx, ct: Ct, ds: readonly string[]): Card | null;
  /** the pond tells all */
  audit(t: Transcript): AuditResult;
}

/** The client side of one frog: what it posts (randomness and secrets live inside). */
export interface FrogClient {
  readonly mxid: string;
  key(ctx: HandCtx): { pk: string; proof: { R: string; z: string } };
  shuffle(ctx: HandCtx, deckIn: readonly Ct[]): { deck: Ct[]; commit: string };
  shares(ctx: HandCtx, deck: readonly Ct[], positions: readonly number[]): ShareItem[];
  reveal(ctx: HandCtx): { sk: string; seed: string };
  /** own hole card at position k, given every other frog's d for it */
  peek(ctx: HandCtx, deck: readonly Ct[], k: number, otherDs: readonly string[]): Card | null;
}

/**
 * Cache the protocol's answers (the fold re-checks the same proofs on every refold). Keys are the
 * full inputs; audits are keyed by the SHA-256 of the transcript.
 */
export function memoProtocol(p: Protocol, max = 50_000): Protocol {
  const cache = new Map<string, unknown>();
  const memo = <T>(key: string, f: () => T): T => {
    if (cache.has(key)) return cache.get(key) as T;
    const v = f();
    if (cache.size >= max) cache.delete(cache.keys().next().value as string);
    cache.set(key, v);
    return v;
  };
  return {
    initialDeck: () => p.initialDeck(),
    checkKey: (ctx, m, pk, proof) => memo(`k|${ctx.room}|${ctx.hand}|${m}|${pk}|${proof.R}|${proof.z}`, () => p.checkKey(ctx, m, pk, proof)),
    checkDeck: (ctx, m, deck) => memo(`d|${ctx.hand}|${m}|${sha256Hex(JSON.stringify(deck))}`, () => p.checkDeck(ctx, m, deck)),
    checkShare: (ctx, m, pk, ct, s) => memo(`s|${ctx.room}|${ctx.hand}|${m}|${pk}|${ct[0]}|${ct[1]}|${s.k}|${s.d}|${s.c}|${s.z}`, () => p.checkShare(ctx, m, pk, ct, s)),
    open: (ctx, ct, ds) => p.open(ctx, ct, ds),
    audit: (t) => memo(`a|${sha256Hex(JSON.stringify(t))}`, () => p.audit(t)),
  };
}
