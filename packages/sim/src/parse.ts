/**
 * Validation of untrusted room content. Every parse* returns null for anything malformed,
 * oversized, of an unknown version or with unknown values, so every client ignores the same events.
 */
import { ACT_KINDS, type ActKind } from "./poker";

export const NS = "io.lock_and_croak.";
export const EV = {
  frog: NS + "frog",
  seat: NS + "seat",
  hand: NS + "hand",
  key: NS + "key",
  shuffle: NS + "shuffle",
  share: NS + "share",
  act: NS + "act",
  reveal: NS + "reveal",
  claim: NS + "claim",
  hello: NS + "hello",
  digest: NS + "digest",
} as const;
export const CHAIN_TYPES = [EV.seat, EV.hand, EV.key, EV.shuffle, EV.share, EV.act, EV.reveal, EV.claim] as const;

/** max encoded size of one event's content (digests have their own cap) */
export const MAX_EVENT_BYTES = 8 * 1024;
export const MAX_SEATS = 6;
export const BLINDS: [number, number] = [10, 20];
export const START_STACK = 1000;

/** A room event, normalised (like Sorting Socks' toEv). */
export interface RoomEvent {
  type: string;
  sender: string;
  content: unknown;
  event_id: string;
  /** origin_server_ts */
  ts: number;
  state_key?: string;
}

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
export const isInt = (v: unknown, lo = 0, hi = Number.MAX_SAFE_INTEGER): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
export const isStr = (v: unknown, max = 255, min = 1): v is string => typeof v === "string" && v.length >= min && v.length <= max;
export const isMxid = (v: unknown): v is string => isStr(v) && /^@[^:\s]+:\S+$/.test(v);
export const isEventId = (v: unknown): v is string => isStr(v) && !/\s/.test(v);
/** a 32-byte value (ristretto point or scalar, seed) as unpadded base64url */
export const isB64 = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);
export const isHex64 = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

const enc = new TextEncoder();
export function byteSize(v: unknown): number {
  try {
    return enc.encode(JSON.stringify(v) ?? "").length;
  } catch {
    return Infinity;
  }
}

function base(c: unknown, max = MAX_EVENT_BYTES): Obj | null {
  if (!isObj(c) || c.v !== 1) return null;
  if (byteSize(c) > max) return null;
  return c;
}

// ------------------------------------------------------------------ seat

export type SeatAct = "sit" | "leave" | "out" | "back" | "refill";
export interface SeatContent {
  act: SeatAct;
  pad?: number;
}
const SEAT_ACTS: readonly SeatAct[] = ["sit", "leave", "out", "back", "refill"];

export function parseSeat(c: unknown): SeatContent | null {
  const o = base(c);
  if (!o || !SEAT_ACTS.includes(o.act as SeatAct)) return null;
  const act = o.act as SeatAct;
  if (act === "sit") {
    if (!isInt(o.pad, 0, MAX_SEATS - 1)) return null;
    return { act, pad: o.pad };
  }
  if (o.pad !== undefined) return null;
  return { act };
}

// ------------------------------------------------------------------ hand

export interface HandContent {
  prev: string;
  prevHand: string;
  button: string;
  seats: { mxid: string; stack: number }[];
  blinds: [number, number];
}

export function parseHand(c: unknown): HandContent | null {
  const o = base(c);
  if (!o) return null;
  if (!isEventId(o.prev) || !(o.prevHand === "genesis" || isHex64(o.prevHand)) || !isMxid(o.button)) return null;
  if (!Array.isArray(o.seats) || o.seats.length < 2 || o.seats.length > MAX_SEATS) return null;
  const seats: HandContent["seats"] = [];
  for (const s of o.seats) {
    if (!isObj(s) || !isMxid(s.mxid) || !isInt(s.stack, 1, 1e9)) return null;
    if (seats.some((x) => x.mxid === s.mxid)) return null;
    seats.push({ mxid: s.mxid, stack: s.stack });
  }
  if (!seats.some((s) => s.mxid === o.button)) return null;
  if (!Array.isArray(o.blinds) || o.blinds.length !== 2 || !isInt(o.blinds[0], 1, 1e6) || !isInt(o.blinds[1], 1, 1e6)) return null;
  return { prev: o.prev, prevHand: o.prevHand as string, button: o.button, seats, blinds: [o.blinds[0], o.blinds[1]] };
}

// ------------------------------------------------------------------ key

export interface KeyContent {
  hand: string;
  prev: string;
  pk: string;
  proof: { R: string; z: string };
}

function handRef(o: Obj): { hand: string; prev: string } | null {
  return isEventId(o.hand) && isEventId(o.prev) ? { hand: o.hand, prev: o.prev } : null;
}

export function parseKey(c: unknown): KeyContent | null {
  const o = base(c);
  const r = o && handRef(o);
  if (!o || !r || !isB64(o.pk) || !isObj(o.proof) || !isB64(o.proof.R) || !isB64(o.proof.z)) return null;
  return { ...r, pk: o.pk, proof: { R: o.proof.R, z: o.proof.z } };
}

// ------------------------------------------------------------------ shuffle

export type Ct = [string, string];
export interface ShuffleContent {
  hand: string;
  prev: string;
  deck: Ct[];
  commit: string;
}

export function parseShuffle(c: unknown): ShuffleContent | null {
  const o = base(c);
  const r = o && handRef(o);
  if (!o || !r || !isHex64(o.commit) || !Array.isArray(o.deck) || o.deck.length !== 52) return null;
  const deck: Ct[] = [];
  for (const ct of o.deck) {
    if (!Array.isArray(ct) || ct.length !== 2 || !isB64(ct[0]) || !isB64(ct[1])) return null;
    deck.push([ct[0], ct[1]]);
  }
  return { ...r, deck, commit: o.commit };
}

// ------------------------------------------------------------------ share

export type ShareStreet = "hole" | "flop" | "turn" | "river" | "show";
export const SHARE_STREETS: readonly ShareStreet[] = ["hole", "flop", "turn", "river", "show"];
export interface ShareItem {
  k: number;
  d: string;
  c: string;
  z: string;
}
export interface ShareContent {
  hand: string;
  prev: string;
  street: ShareStreet;
  shares: ShareItem[];
}

export function parseShare(c: unknown): ShareContent | null {
  const o = base(c);
  const r = o && handRef(o);
  if (!o || !r || !SHARE_STREETS.includes(o.street as ShareStreet)) return null;
  if (!Array.isArray(o.shares) || o.shares.length < 1 || o.shares.length > 10) return null;
  const shares: ShareItem[] = [];
  for (const s of o.shares) {
    if (!isObj(s) || !isInt(s.k, 0, 51) || !isB64(s.d) || !isB64(s.c) || !isB64(s.z)) return null;
    if (shares.some((x) => x.k === s.k)) return null;
    shares.push({ k: s.k, d: s.d, c: s.c, z: s.z });
  }
  return { ...r, street: o.street as ShareStreet, shares };
}

// ------------------------------------------------------------------ act

export interface ActContent {
  hand: string;
  prev: string;
  seq: number;
  a: ActKind;
  to?: number;
}

export function parseAct(c: unknown): ActContent | null {
  const o = base(c);
  const r = o && handRef(o);
  if (!o || !r || !isInt(o.seq, 0, 10_000) || !ACT_KINDS.includes(o.a as ActKind)) return null;
  if (o.to !== undefined && !isInt(o.to, 0, 1e9)) return null;
  const out: ActContent = { ...r, seq: o.seq, a: o.a as ActKind };
  if (o.to !== undefined) out.to = o.to as number;
  return out;
}

// ------------------------------------------------------------------ reveal

export interface RevealContent {
  hand: string;
  prev: string;
  sk: string;
  seed: string;
}

export function parseReveal(c: unknown): RevealContent | null {
  const o = base(c);
  const r = o && handRef(o);
  if (!o || !r || !isB64(o.sk) || !isB64(o.seed)) return null;
  return { ...r, sk: o.sk, seed: o.seed };
}

// ------------------------------------------------------------------ claim

export type ClaimStep = "key" | "shuffle" | "share" | "act" | "reveal";
export const CLAIM_STEPS: readonly ClaimStep[] = ["key", "shuffle", "share", "act", "reveal"];
export interface ClaimContent {
  hand: string;
  prev: string;
  who: string;
  step: ClaimStep;
}

export function parseClaim(c: unknown): ClaimContent | null {
  const o = base(c);
  const r = o && handRef(o);
  if (!o || !r || !isMxid(o.who) || !CLAIM_STEPS.includes(o.step as ClaimStep)) return null;
  return { ...r, who: o.who, step: o.step as ClaimStep };
}

export function parseHello(c: unknown): { v: 1 } | null {
  const o = base(c, 256);
  return o ? { v: 1 } : null;
}

// ------------------------------------------------------------------ typed chain events

export type ChainEvent =
  | { t: "seat"; c: SeatContent }
  | { t: "hand"; c: HandContent }
  | { t: "key"; c: KeyContent }
  | { t: "shuffle"; c: ShuffleContent }
  | { t: "share"; c: ShareContent }
  | { t: "act"; c: ActContent }
  | { t: "reveal"; c: RevealContent }
  | { t: "claim"; c: ClaimContent };

export interface Parsed {
  id: string;
  sender: string;
  ts: number;
  ev: ChainEvent;
}

/** Parse one timeline event of the table chain; null for anything else. */
export function parseChain(e: RoomEvent): Parsed | null {
  if (!e || e.state_key !== undefined || !isEventId(e.event_id) || !isMxid(e.sender) || !isInt(e.ts, 0)) return null;
  let ev: ChainEvent | null = null;
  switch (e.type) {
    case EV.seat: {
      const c = parseSeat(e.content);
      ev = c && { t: "seat", c };
      break;
    }
    case EV.hand: {
      const c = parseHand(e.content);
      ev = c && { t: "hand", c };
      break;
    }
    case EV.key: {
      const c = parseKey(e.content);
      ev = c && { t: "key", c };
      break;
    }
    case EV.shuffle: {
      const c = parseShuffle(e.content);
      ev = c && { t: "shuffle", c };
      break;
    }
    case EV.share: {
      const c = parseShare(e.content);
      ev = c && { t: "share", c };
      break;
    }
    case EV.act: {
      const c = parseAct(e.content);
      ev = c && { t: "act", c };
      break;
    }
    case EV.reveal: {
      const c = parseReveal(e.content);
      ev = c && { t: "reveal", c };
      break;
    }
    case EV.claim: {
      const c = parseClaim(e.content);
      ev = c && { t: "claim", c };
      break;
    }
  }
  return ev ? { id: e.event_id, sender: e.sender, ts: e.ts, ev } : null;
}

/** chain order: (origin_server_ts, event_id) */
export const chainOrder = (a: { ts: number; id: string }, b: { ts: number; id: string }) =>
  a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
