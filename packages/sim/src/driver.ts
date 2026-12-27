/**
 * The client side of the protocol as pure functions: what must frog `me` post now, and the exact
 * event content for it. The widget (proto.ts), the practice bots and the tests all use this, so
 * there is one source of truth for "whose turn is it to do what".
 */
import type { Card } from "./cards";
import { BLINDS, EV, type ClaimStep, type ShareStreet } from "./parse";
import { type Action, legal, type Legal } from "./poker";
import type { FrogClient, Protocol } from "./protocol";
import {
  type HandRun,
  type Table,
  canRefill,
  finalDeck,
  handCtx,
  holePositions,
  predictHand,
  shareSenders,
  shareStreetOf,
  sharePositions,
  wait,
} from "./table";

export type Duty =
  | { step: "key" }
  | { step: "shuffle" }
  | { step: "share"; street: ShareStreet; positions: number[] }
  | { step: "act"; legal: Legal }
  | { step: "reveal" };

/** The protocol step frog `me` owes in the running hand, or null. */
export function duty(t: Table, me: string): Duty | null {
  const h = t.hand;
  if (!h || !h.seats.includes(me)) return null;
  switch (h.phase) {
    case "keys":
      return h.keys[me] ? null : { step: "key" };
    case "shuffle":
      return h.seats[h.shuffles.length] === me ? { step: "shuffle" } : null;
    case "bet": {
      const lg = legal(h.bet);
      return lg && h.bet.seats[h.bet.actor]!.id === me ? { step: "act", legal: lg } : null;
    }
    case "reveal":
      return h.reveals[me] ? null : { step: "reveal" };
    default: {
      const st = shareStreetOf(h.phase)!;
      if (h.shares[st]?.[me] || !shareSenders(h, st).includes(me)) return null;
      return { step: "share", street: st, positions: sharePositions(h, st, me) };
    }
  }
}

export interface Outgoing {
  type: string;
  content: Record<string, unknown>;
}

/** Build the event for an automatic duty (everything but "act", which is the player's choice). */
export function perform(t: Table, room: string, d: Exclude<Duty, { step: "act" }>, client: FrogClient, protocol: Protocol): Outgoing {
  const h = t.hand!;
  const ctx = handCtx(room, h);
  const base = { v: 1, hand: h.id };
  switch (d.step) {
    case "key": {
      const k = client.key(ctx);
      return { type: EV.key, content: { ...base, prev: h.id, pk: k.pk, proof: k.proof } };
    }
    case "shuffle": {
      const prevShuffle = h.shuffles[h.shuffles.length - 1];
      const deckIn = prevShuffle ? prevShuffle.deck : protocol.initialDeck();
      const s = client.shuffle(ctx, deckIn);
      return { type: EV.shuffle, content: { ...base, prev: prevShuffle ? prevShuffle.id : h.lastKey, deck: s.deck, commit: s.commit } };
    }
    case "share": {
      const shares = client.shares(ctx, finalDeck(h)!, d.positions);
      return { type: EV.share, content: { ...base, prev: h.lastId, street: d.street, shares } };
    }
    case "reveal": {
      const r = client.reveal(ctx);
      return { type: EV.reveal, content: { ...base, prev: h.lastId, sk: r.sk, seed: r.seed } };
    }
  }
}

export function actEvent(t: Table, a: Action): Outgoing {
  const h = t.hand!;
  const content: Record<string, unknown> = { v: 1, hand: h.id, prev: h.lastId, seq: h.bet.seq, a: a.a };
  if (a.to !== undefined) content.to = a.to;
  return { type: EV.act, content };
}

/** The hand start a frog may post at time `ts` (null when no hand can start or `me` cannot start it). */
export function handEvent(t: Table, me: string, ts: number): Outgoing | null {
  const n = predictHand(t, ts);
  if (!n || !n.seats.some((s) => s.mxid === me)) return null;
  const prev = t.verdicts[t.verdicts.length - 1]?.hand ?? "genesis";
  return { type: EV.hand, content: { v: 1, prev, prevHand: t.verdictHash, button: n.button, seats: n.seats, blinds: [BLINDS[0], BLINDS[1]] } };
}

export function seatEvent(act: "sit" | "leave" | "out" | "back" | "refill", pad?: number): Outgoing {
  return { type: EV.seat, content: pad === undefined ? { v: 1, act } : { v: 1, act, pad } };
}

export const refillAllowed = canRefill;

/** A claim frog `me` may post at time `now` (the wait is over), or null. */
export function claimEvent(t: Table, me: string, now: number): Outgoing | null {
  const h = t.hand;
  const w = wait(t);
  if (!h || !w || now <= w.deadline || w.who.length === 0) return null;
  if (!t.pads.includes(me) && !h.seats.includes(me)) return null;
  return { type: EV.claim, content: { v: 1, hand: h.id, prev: h.lastId, who: w.who[0]!, step: w.step satisfies ClaimStep } };
}

/** Frog `me`'s own hole cards (needs every other frog's hole share and the client's own key). */
export function myHole(t: Table, room: string, me: string, client: FrogClient): Card[] | null {
  const h = t.hand;
  if (!h) return null;
  return holeOf(h, room, me, client);
}

export function holeOf(h: HandRun, room: string, me: string, client: FrogClient): Card[] | null {
  const s = h.seats.indexOf(me);
  const deck = finalDeck(h);
  const got = h.shares.hole;
  if (s < 0 || !deck || !got) return null;
  if (h.seats.some((m) => m !== me && !got[m])) return null;
  const out: Card[] = [];
  for (const k of holePositions(s)) {
    const ds = h.seats.filter((m) => m !== me).map((m) => got[m]!.shares.find((x) => x.k === k)!.d);
    const c = client.peek(handCtx(room, h), deck, k, ds);
    if (c === null) return null;
    out.push(c);
  }
  return out;
}
