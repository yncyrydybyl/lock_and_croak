/**
 * The table fold: every client folds the same room events into the same table state.
 *
 * - The table is one event chain. Events are processed in chain order (origin_server_ts, event_id);
 *   for every slot ("the next expected event") the first valid event wins, everything else is
 *   ignored identically everywhere. Because the order is fixed by the events themselves, the
 *   result does not depend on the order in which a client received them.
 * - Each frog writes only its own events. Stacks, verdicts and the board are derived, never trusted.
 * - Cryptography is behind the Protocol seam (protocol.ts).
 * - Timeouts never read a clock: a claim counts only when its own origin_server_ts is past the
 *   deadline of the wait it names, and the awaited event did not come before it in chain order.
 *
 * Pure: no DOM, no Date, no Math.random. The Table is plain JSON (snapshots, digests, caches).
 */
import { type Card, isCard } from "./cards";
import { evaluate } from "./evaluator";
import { canonical, sha256Hex } from "./hash";
import {
  BLINDS,
  type ClaimStep,
  type Ct,
  type Parsed,
  type RoomEvent,
  type ShareItem,
  type ShareStreet,
  MAX_SEATS,
  START_STACK,
  chainOrder,
  parseChain,
} from "./parse";
import { type Payout, payout } from "./pots";
import { type BetState, act, legal, live, nextStreet, startBetting, wonByFold } from "./poker";
import type { Fault, HandCtx, Protocol, Transcript } from "./protocol";

export const ACT_WAIT_MS = 45_000 + 15_000;
export const ACT_GRACE_MS = 15_000;
export const STEP_WAIT_MS = 30_000 + 15_000;
export const PENALTY_BB = 2;
export const BAN_HANDS = 3;
/** a ban also ends after this long, so a table of two is never stuck */
export const BAN_MS = 30 * 60_000;
export const DAY_MS = 86_400_000;
export const MAX_VERDICTS = 20;

export type Phase = "keys" | "shuffle" | "hole" | "bet" | "flop" | "turn" | "river" | "show" | "reveal";
const STREET_PHASE = ["hole", "flop", "turn", "river"] as const;

export interface Stamp {
  id: string;
  ts: number;
}

export interface HandRun {
  id: string;
  ts: number;
  by: string;
  button: string;
  /** deal order: left of the button first, the button last */
  seats: string[];
  start: Record<string, number>;
  blinds: [number, number];
  phase: Phase;
  keys: Record<string, Stamp & { pk: string; proof: { R: string; z: string } }>;
  lastKey: string;
  shuffles: (Stamp & { mxid: string; deck: Ct[]; commit: string })[];
  shares: Partial<Record<ShareStreet, Record<string, Stamp & { shares: ShareItem[] }>>>;
  acts: (Stamp & { mxid: string; a: string; to?: number; timeout?: boolean })[];
  reveals: Record<string, Stamp & { sk: string; seed: string }>;
  bet: BetState;
  board: Card[];
  /** hole cards opened at the showdown */
  shown: Record<string, Card[]>;
  /** a combined card was not a card or came twice; the audit will name who */
  broken: boolean;
  /** origin_server_ts of the event that opened the current wait */
  waitSince: number;
  /** ids of every accepted event of this hand (for `prev`) */
  ids: Record<string, true>;
  lastId: string;
  /** settlement computed at the end of play, applied when the audit passes */
  result: { endedBy: "fold" | "showdown"; payout: Payout; scores: Record<string, number> } | null;
}

export type VerdictKind = "ok" | "cancel" | "void-timeout" | "void-audit";

export interface Verdict {
  hand: string;
  ts: number;
  kind: VerdictKind;
  void: boolean;
  seats: string[];
  button: string;
  start: Record<string, number>;
  /** stacks after the hand for every frog dealt in */
  stacks: Record<string, number>;
  /** glints each frog won (+) or lost (-) */
  delta: Record<string, number>;
  offenders: string[];
  faults: Fault[];
  /** missing step for timeouts */
  step?: ClaimStep;
  board: Card[];
  shown: Record<string, Card[]>;
  folded: string[];
  endedBy?: "fold" | "showdown";
  payout?: Payout;
  scores?: Record<string, number>;
  /** the audited deal: deck position -> card (all hole cards become public) */
  cards?: (Card | null)[];
  riverAggressor: string | null;
  /** frogs that timed out on a betting turn this hand */
  slept: string[];
  hash: string;
}

export interface Table {
  v: 1;
  pads: (string | null)[];
  stacks: Record<string, number>;
  out: Record<string, true>;
  ban: Record<string, { hands: number; until: number }>;
  /** UTC day number of the last refill */
  refills: Record<string, number>;
  /** betting turns timed out in a row */
  timeouts: Record<string, number>;
  /** applied when the running hand ends */
  pending: Record<string, "leave" | "out">;
  buttonPad: number;
  verdictHash: string;
  hand: HandRun | null;
  verdicts: Verdict[];
  hands: number;
  /** last processed event; a fold from a snapshot skips everything up to here */
  cursor: Stamp | null;
}

export interface FoldOptions {
  room: string;
  protocol: Protocol;
}

export function emptyTable(): Table {
  return {
    v: 1,
    pads: Array.from({ length: MAX_SEATS }, () => null),
    stacks: {},
    out: {},
    ban: {},
    refills: {},
    timeouts: {},
    pending: {},
    buttonPad: -1,
    verdictHash: "genesis",
    hand: null,
    verdicts: [],
    hands: 0,
    cursor: null,
  };
}

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

// ------------------------------------------------------------------ positions

/** deck positions of the s-th seat's hole cards */
export const holePositions = (s: number): [number, number] => [2 * s, 2 * s + 1];
export function boardPositions(n: number, street: "flop" | "turn" | "river"): number[] {
  if (street === "flop") return [2 * n, 2 * n + 1, 2 * n + 2];
  return street === "turn" ? [2 * n + 3] : [2 * n + 4];
}

/** the positions frog `me` must post shares for on a street */
export function sharePositions(h: Pick<HandRun, "seats">, street: ShareStreet, me: string): number[] {
  const n = h.seats.length;
  const s = h.seats.indexOf(me);
  if (s < 0) return [];
  if (street === "hole") return h.seats.flatMap((_, i) => (i === s ? [] : holePositions(i)));
  if (street === "show") return holePositions(s);
  return boardPositions(n, street);
}

export const finalDeck = (h: HandRun): Ct[] | null => h.shuffles[h.seats.length - 1]?.deck ?? null;
export const handCtx = (room: string, h: Pick<HandRun, "id" | "seats"> & Partial<Pick<HandRun, "keys">>): HandCtx => {
  const keys = h.keys;
  return keys && h.seats.every((m) => keys[m]) ? { room, hand: h.id, seats: h.seats, pks: h.seats.map((m) => keys[m]!.pk) } : { room, hand: h.id, seats: h.seats };
};

// ------------------------------------------------------------------ eligibility and the next hand

export const seatedPad = (t: Table, mxid: string) => t.pads.indexOf(mxid);
export const isSeated = (t: Table, mxid: string) => t.pads.includes(mxid);

export function banned(t: Table, mxid: string, ts: number): boolean {
  const b = t.ban[mxid];
  return !!b && b.hands > 0 && ts < b.until;
}

export function eligible(t: Table, mxid: string, ts: number): boolean {
  return isSeated(t, mxid) && !t.out[mxid] && (t.stacks[mxid] ?? 0) > 0 && !banned(t, mxid, ts);
}

export interface NextHand {
  button: string;
  buttonPad: number;
  seats: { mxid: string; stack: number }[];
}

/** what a valid hand start at time `ts` must say, null when no hand can start */
export function predictHand(t: Table, ts: number): NextHand | null {
  if (t.hand) return null;
  const pads: number[] = [];
  for (let p = 0; p < MAX_SEATS; p++) {
    const m = t.pads[p];
    if (m && eligible(t, m, ts)) pads.push(p);
  }
  if (pads.length < 2) return null;
  const buttonPad = pads.find((p) => p > t.buttonPad) ?? pads[0]!;
  const bi = pads.indexOf(buttonPad);
  const order = [...pads.slice(bi + 1), ...pads.slice(0, bi + 1)];
  return {
    button: t.pads[buttonPad]!,
    buttonPad,
    seats: order.map((p) => ({ mxid: t.pads[p]!, stack: t.stacks[t.pads[p]!]! })),
  };
}

export const utcDay = (ts: number) => Math.floor(ts / DAY_MS);

export function canRefill(t: Table, mxid: string, ts: number): boolean {
  if (!isSeated(t, mxid)) return false;
  if (t.hand && t.hand.seats.includes(mxid)) return false;
  return (t.stacks[mxid] ?? START_STACK) < START_STACK && t.refills[mxid] !== utcDay(ts);
}

// ------------------------------------------------------------------ waits

export function stepOf(phase: Phase): ClaimStep {
  switch (phase) {
    case "keys":
      return "key";
    case "shuffle":
      return "shuffle";
    case "bet":
      return "act";
    case "reveal":
      return "reveal";
    default:
      return "share";
  }
}

export const shareStreetOf = (phase: Phase): ShareStreet | null =>
  phase === "hole" || phase === "flop" || phase === "turn" || phase === "river" || phase === "show" ? phase : null;

/** frogs that must post a share on this street */
export function shareSenders(h: HandRun, street: ShareStreet): string[] {
  if (street === "show") return h.bet.seats.filter((s) => !s.folded).map((s) => s.id);
  return h.seats;
}

/** frogs the current wait is waiting for */
export function missing(h: HandRun): string[] {
  switch (h.phase) {
    case "keys":
      return h.seats.filter((m) => !h.keys[m]);
    case "shuffle":
      return [h.seats[h.shuffles.length]!];
    case "bet":
      return h.bet.actor >= 0 ? [h.bet.seats[h.bet.actor]!.id] : [];
    case "reveal":
      return h.seats.filter((m) => !h.reveals[m]);
    default: {
      const st = shareStreetOf(h.phase)!;
      const got = h.shares[st] ?? {};
      return shareSenders(h, st).filter((m) => !got[m]);
    }
  }
}

export interface Wait {
  step: ClaimStep;
  phase: Phase;
  who: string[];
  since: number;
  deadline: number;
  /** betting only: when the dragonfly turns orange */
  grace?: number;
}

export function wait(t: Table): Wait | null {
  const h = t.hand;
  if (!h) return null;
  const step = stepOf(h.phase);
  const ms = step === "act" ? ACT_WAIT_MS : STEP_WAIT_MS;
  const w: Wait = { step, phase: h.phase, who: missing(h), since: h.waitSince, deadline: h.waitSince + ms };
  if (step === "act") w.grace = h.waitSince + ACT_WAIT_MS - ACT_GRACE_MS;
  return w;
}

// ------------------------------------------------------------------ the fold

/**
 * Fold room events into a table. `base` is a snapshot to continue from (events up to its cursor
 * are skipped); it is not mutated.
 */
export function foldTable(events: readonly RoomEvent[], opts: FoldOptions, base?: Table): Table {
  const t = base ? clone(base) : emptyTable();
  const parsed: Parsed[] = [];
  const seen = new Set<string>();
  for (const e of events) {
    const p = parseChain(e);
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    if (t.cursor && chainOrder(p, t.cursor) <= 0) continue;
    parsed.push(p);
  }
  parsed.sort(chainOrder);
  for (const p of parsed) {
    step(t, p, opts);
    t.cursor = { id: p.id, ts: p.ts };
  }
  return t;
}

/** Apply one parsed event (already in chain order). Returns true when it was accepted. */
export function step(t: Table, p: Parsed, opts: FoldOptions): boolean {
  try {
    return apply(t, p, opts);
  } catch {
    // a protocol implementation that throws on hostile input must not break the fold
    return false;
  }
}

function apply(t: Table, p: Parsed, o: FoldOptions): boolean {
  const { ev } = p;
  if (ev.t === "seat") return applySeat(t, p, ev.c.act, ev.c.pad);
  if (ev.t === "hand") return applyHand(t, p, ev.c);
  const h = t.hand;
  if (!h || ev.c.hand !== h.id || !h.ids[ev.c.prev]) return false;
  if (ev.t === "claim") return applyClaim(t, h, p, ev.c.who, ev.c.step, o);
  if (!h.seats.includes(p.sender)) return false;
  const ctx = handCtx(o.room, h);
  switch (ev.t) {
    case "key": {
      if (h.phase !== "keys" || h.keys[p.sender]) return false;
      if (Object.values(h.keys).some((k) => k.pk === ev.c.pk)) return false;
      if (!o.protocol.checkKey(ctx, p.sender, ev.c.pk, ev.c.proof)) return false;
      h.keys[p.sender] = { id: p.id, ts: p.ts, pk: ev.c.pk, proof: ev.c.proof };
      h.lastKey = p.id;
      accept(h, p);
      if (h.seats.every((m) => h.keys[m])) enter(h, "shuffle", p.ts);
      return true;
    }
    case "shuffle": {
      if (h.phase !== "shuffle" || h.seats[h.shuffles.length] !== p.sender) return false;
      const want = h.shuffles.length ? h.shuffles[h.shuffles.length - 1]!.id : h.lastKey;
      if (ev.c.prev !== want) return false;
      if (!o.protocol.checkDeck(ctx, p.sender, ev.c.deck)) return false;
      h.shuffles.push({ id: p.id, ts: p.ts, mxid: p.sender, deck: ev.c.deck, commit: ev.c.commit });
      accept(h, p);
      if (h.shuffles.length === h.seats.length) enter(h, "hole", p.ts);
      return true;
    }
    case "share": {
      const st = shareStreetOf(h.phase);
      if (!st || ev.c.street !== st) return false;
      const got = (h.shares[st] ??= {});
      if (got[p.sender] || !shareSenders(h, st).includes(p.sender)) return false;
      const want = sharePositions(h, st, p.sender);
      const ks = ev.c.shares.map((s) => s.k);
      if (ks.length !== want.length || !want.every((k) => ks.includes(k))) return false;
      const deck = finalDeck(h)!;
      const pk = h.keys[p.sender]!.pk;
      for (const s of ev.c.shares) if (!o.protocol.checkShare(ctx, p.sender, pk, deck[s.k]!, s)) return false;
      got[p.sender] = { id: p.id, ts: p.ts, shares: ev.c.shares };
      accept(h, p);
      if (shareSenders(h, st).every((m) => got[m])) streetDone(t, h, st, p.ts, o);
      return true;
    }
    case "act": {
      if (h.phase !== "bet" || ev.c.seq !== h.bet.seq) return false;
      const a = ev.c.to === undefined ? { a: ev.c.a } : { a: ev.c.a, to: ev.c.to };
      const r = act(h.bet, p.sender, a);
      if (!r.ok) return false;
      h.bet = r.st;
      h.acts.push({ id: p.id, ts: p.ts, mxid: p.sender, ...a });
      t.timeouts[p.sender] = 0;
      accept(h, p);
      afterBet(t, h, p.ts, o);
      return true;
    }
    case "reveal": {
      if (h.phase !== "reveal" || h.reveals[p.sender]) return false;
      h.reveals[p.sender] = { id: p.id, ts: p.ts, sk: ev.c.sk, seed: ev.c.seed };
      accept(h, p);
      if (h.seats.every((m) => h.reveals[m])) audit(t, h, p.ts, o);
      return true;
    }
  }
  return false;
}

function accept(h: HandRun, p: Parsed) {
  h.ids[p.id] = true;
  h.lastId = p.id;
}

function enter(h: HandRun, phase: Phase, ts: number) {
  h.phase = phase;
  h.waitSince = ts;
}

// ------------------------------------------------------------------ seats

function applySeat(t: Table, p: Parsed, a: string, pad?: number): boolean {
  const m = p.sender;
  const inHand = !!t.hand && t.hand.seats.includes(m);
  switch (a) {
    case "sit": {
      if (pad === undefined || t.pads[pad] !== null || isSeated(t, m)) return false;
      if (t.pending[m] === "leave") return false; // still finishing a hand on another pad
      t.pads[pad] = m;
      if (t.stacks[m] === undefined) t.stacks[m] = START_STACK;
      delete t.out[m];
      t.timeouts[m] = 0;
      return true;
    }
    case "leave": {
      if (!isSeated(t, m)) return false;
      if (inHand) t.pending[m] = "leave";
      else t.pads[seatedPad(t, m)] = null;
      return true;
    }
    case "out": {
      if (!isSeated(t, m) || t.out[m]) return false;
      if (inHand) t.pending[m] = "out";
      else t.out[m] = true;
      return true;
    }
    case "back": {
      if (!isSeated(t, m)) return false;
      if (!t.out[m] && t.pending[m] !== "out") return false;
      delete t.out[m];
      if (t.pending[m] === "out") delete t.pending[m];
      t.timeouts[m] = 0;
      return true;
    }
    case "refill": {
      if (!canRefill(t, m, p.ts)) return false;
      t.stacks[m] = START_STACK;
      t.refills[m] = utcDay(p.ts);
      return true;
    }
  }
  return false;
}

// ------------------------------------------------------------------ hand start

function applyHand(t: Table, p: Parsed, c: { prevHand: string; button: string; seats: { mxid: string; stack: number }[]; blinds: [number, number] }): boolean {
  if (t.hand || !eligible(t, p.sender, p.ts)) return false;
  const want = predictHand(t, p.ts);
  if (!want || c.prevHand !== t.verdictHash || c.button !== want.button) return false;
  if (c.blinds[0] !== BLINDS[0] || c.blinds[1] !== BLINDS[1]) return false;
  if (c.seats.length !== want.seats.length) return false;
  for (let i = 0; i < want.seats.length; i++) {
    if (c.seats[i]!.mxid !== want.seats[i]!.mxid || c.seats[i]!.stack !== want.seats[i]!.stack) return false;
  }
  const seats = want.seats.map((s) => s.mxid);
  const start: Record<string, number> = {};
  for (const s of want.seats) start[s.mxid] = s.stack;
  t.buttonPad = want.buttonPad;
  for (const [m, b] of Object.entries(t.ban)) {
    if (!seats.includes(m) && b.hands > 0) b.hands--;
    if (b.hands <= 0 || p.ts >= b.until) delete t.ban[m];
  }
  t.hand = {
    id: p.id,
    ts: p.ts,
    by: p.sender,
    button: want.button,
    seats,
    start,
    blinds: [BLINDS[0], BLINDS[1]],
    phase: "keys",
    keys: {},
    lastKey: "",
    shuffles: [],
    shares: {},
    acts: [],
    reveals: {},
    bet: startBetting(want.seats.map((s) => ({ id: s.mxid, stack: s.stack })), [BLINDS[0], BLINDS[1]]),
    board: [],
    shown: {},
    broken: false,
    waitSince: p.ts,
    ids: { [p.id]: true },
    lastId: p.id,
    result: null,
  };
  return true;
}

// ------------------------------------------------------------------ streets and betting

function streetDone(t: Table, h: HandRun, st: ShareStreet, ts: number, o: FoldOptions) {
  const ctx = handCtx(o.room, h);
  const deck = finalDeck(h)!;
  const dsFor = (k: number): string[] => {
    const out: string[] = [];
    for (const street of ["hole", "flop", "turn", "river", "show"] as const) {
      for (const e of Object.values(h.shares[street] ?? {})) for (const s of e.shares) if (s.k === k) out.push(s.d);
    }
    return out;
  };
  const openAt = (k: number): Card | null => {
    const c = o.protocol.open(ctx, deck[k]!, dsFor(k));
    return c !== null && isCard(c) ? c : null;
  };
  if (st === "hole") {
    enter(h, "bet", ts);
    afterBet(t, h, ts, o);
    return;
  }
  if (st === "show") {
    for (const s of h.bet.seats) {
      if (s.folded) continue;
      const i = h.seats.indexOf(s.id);
      const cs = holePositions(i).map(openAt);
      if (cs.some((c) => c === null)) h.broken = true;
      else h.shown[s.id] = cs as Card[];
    }
    const all = [...h.board, ...Object.values(h.shown).flat()];
    if (new Set(all).size !== all.length) h.broken = true;
    if (!h.broken) {
      const scores: Record<string, number> = {};
      for (const [m, cs] of Object.entries(h.shown)) scores[m] = evaluate([...cs, ...h.board]).score;
      h.result = { endedBy: "showdown", payout: payout(contribs(h), h.seats, scores), scores };
    }
    enter(h, "reveal", ts);
    return;
  }
  const cs = boardPositions(h.seats.length, st).map(openAt);
  if (cs.some((c) => c === null) || cs.some((c) => h.board.includes(c!)) || new Set(cs).size !== cs.length) {
    h.broken = true;
    enter(h, "reveal", ts);
    return;
  }
  h.board.push(...(cs as Card[]));
  h.bet = nextStreet(h.bet);
  enter(h, "bet", ts);
  afterBet(t, h, ts, o);
}

const contribs = (h: HandRun) => h.bet.seats.map((s) => ({ id: s.id, total: s.total, folded: s.folded }));

function afterBet(_t: Table, h: HandRun, ts: number, _o: FoldOptions) {
  if (wonByFold(h.bet)) {
    h.result = { endedBy: "fold", payout: payout(contribs(h), h.seats, {}), scores: {} };
    enter(h, "reveal", ts);
    return;
  }
  if (h.bet.actor >= 0) {
    enter(h, "bet", ts);
    return;
  }
  // the street is closed
  if (h.bet.street === 3) enter(h, "show", ts);
  else enter(h, STREET_PHASE[h.bet.street + 1]!, ts);
}

// ------------------------------------------------------------------ claims (timeouts)

function applyClaim(t: Table, h: HandRun, p: Parsed, who: string, stepName: ClaimStep, o: FoldOptions): boolean {
  if (!isSeated(t, p.sender) && !h.seats.includes(p.sender)) return false;
  const w = wait(t)!;
  if (w.step !== stepName || !w.who.includes(who) || p.ts <= w.deadline) return false;
  accept(h, p);
  if (stepName === "key") {
    finish(t, h, p.ts, { kind: "cancel", offenders: w.who, faults: [], step: "key" }, o);
    return true;
  }
  if (stepName === "act") {
    const lg = legal(h.bet)!;
    const a = lg.check ? { a: "check" as const } : { a: "fold" as const };
    const r = act(h.bet, who, a);
    if (!r.ok) return false;
    h.bet = r.st;
    h.acts.push({ id: p.id, ts: p.ts, mxid: who, ...a, timeout: true });
    t.timeouts[who] = (t.timeouts[who] ?? 0) + 1;
    if (t.timeouts[who]! >= 2) t.pending[who] = t.pending[who] === "leave" ? "leave" : "out";
    afterBet(t, h, p.ts, o);
    return true;
  }
  finish(t, h, p.ts, { kind: "void-timeout", offenders: w.who, faults: w.who.map((m) => ({ mxid: m, step: stepName, reason: "timeout" })), step: stepName }, o);
  return true;
}

// ------------------------------------------------------------------ the pond tells all

export function transcript(room: string, h: HandRun): Transcript {
  const shares: Transcript["shares"] = [];
  for (const street of ["hole", "flop", "turn", "river", "show"] as const) {
    const got = h.shares[street];
    if (!got) continue;
    for (const m of h.seats) if (got[m]) shares.push({ mxid: m, street, shares: got[m]!.shares });
  }
  return {
    room,
    hand: h.id,
    seats: h.seats.slice(),
    keys: h.seats.filter((m) => h.keys[m]).map((m) => ({ mxid: m, pk: h.keys[m]!.pk, proof: h.keys[m]!.proof })),
    shuffles: h.shuffles.map((s) => ({ mxid: s.mxid, deck: s.deck, commit: s.commit })),
    shares,
    reveals: h.seats.filter((m) => h.reveals[m]).map((m) => ({ mxid: m, sk: h.reveals[m]!.sk, seed: h.reveals[m]!.seed })),
  };
}

function audit(t: Table, h: HandRun, ts: number, o: FoldOptions) {
  const r = o.protocol.audit(transcript(o.room, h));
  if (!r.ok || r.faults.length > 0) {
    const first = r.faults[0];
    const offenders = first ? [first.mxid].filter((m) => h.seats.includes(m)) : [];
    finish(t, h, ts, { kind: "void-audit", offenders, faults: r.faults, cards: r.cards }, o);
    return;
  }
  if (h.broken || !h.result) {
    // cannot happen with a sound protocol (a broken card always has a culprit); void without forfeit
    finish(t, h, ts, { kind: "void-audit", offenders: [], faults: [], cards: r.cards }, o);
    return;
  }
  finish(t, h, ts, { kind: "ok", offenders: [], faults: [], cards: r.cards }, o);
}

interface End {
  kind: VerdictKind;
  offenders: string[];
  faults: Fault[];
  step?: ClaimStep;
  cards?: (Card | null)[];
}

export const verdictHash = (v: { hand: string; stacks: Record<string, number>; void: boolean }) =>
  sha256Hex(canonical({ hand: v.hand, stacks: v.stacks, void: v.void }));

function finish(t: Table, h: HandRun, ts: number, e: End, _o: FoldOptions) {
  const stacks: Record<string, number> = {};
  const isVoid = e.kind !== "ok";
  if (e.kind === "ok") {
    const won = h.result!.payout.won;
    for (const s of h.bet.seats) stacks[s.id] = s.stack + (won[s.id] ?? 0);
  } else {
    for (const m of h.seats) stacks[m] = h.start[m]!;
    if (e.kind !== "cancel") {
      const offenders = e.offenders.filter((m) => h.seats.includes(m));
      const others = h.seats.filter((m) => !offenders.includes(m));
      if (others.length > 0) {
        let pool = 0;
        for (const m of offenders) {
          const put = h.bet.seats.find((s) => s.id === m)!.total;
          const loss = Math.min(h.start[m]!, put + PENALTY_BB * h.blinds[1]);
          stacks[m] = h.start[m]! - loss;
          pool += loss;
        }
        const each = Math.floor(pool / others.length);
        let odd = pool - each * others.length;
        for (const m of others) {
          stacks[m] = stacks[m]! + each + (odd > 0 ? 1 : 0);
          if (odd > 0) odd--;
        }
      }
    }
  }
  const delta: Record<string, number> = {};
  for (const m of h.seats) delta[m] = stacks[m]! - h.start[m]!;
  const v: Verdict = {
    hand: h.id,
    ts,
    kind: e.kind,
    void: isVoid,
    seats: h.seats,
    button: h.button,
    start: h.start,
    stacks,
    delta,
    offenders: e.offenders,
    faults: e.faults,
    board: h.board,
    shown: h.shown,
    folded: h.bet.seats.filter((s) => s.folded).map((s) => s.id),
    riverAggressor: h.bet.riverAggressor,
    slept: [...new Set(h.acts.filter((a) => a.timeout).map((a) => a.mxid))],
    hash: "",
  };
  if (e.step) v.step = e.step;
  if (e.cards) v.cards = e.cards;
  if (e.kind === "ok" && h.result) {
    v.endedBy = h.result.endedBy;
    v.payout = h.result.payout;
    v.scores = h.result.scores;
  }
  v.hash = verdictHash(v);
  // apply
  for (const m of h.seats) t.stacks[m] = stacks[m]!;
  for (const m of e.offenders) {
    t.out[m] = true;
    if (e.kind === "void-audit") t.ban[m] = { hands: BAN_HANDS, until: ts + BAN_MS };
  }
  for (const [m, what] of Object.entries(t.pending)) {
    if (what === "leave") {
      const pad = seatedPad(t, m);
      if (pad >= 0) t.pads[pad] = null;
    } else t.out[m] = true;
    delete t.pending[m];
  }
  t.verdictHash = v.hash;
  t.verdicts.push(v);
  if (t.verdicts.length > MAX_VERDICTS) t.verdicts.splice(0, t.verdicts.length - MAX_VERDICTS);
  t.hands++;
  t.hand = null;
}

/** the last verdict, if any */
export const lastVerdict = (t: Table): Verdict | null => t.verdicts[t.verdicts.length - 1] ?? null;

/** live (not folded) frogs of the running hand */
export const liveFrogs = (h: HandRun) => live(h.bet).map((s) => s.id);
