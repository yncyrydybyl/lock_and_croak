/**
 * No-limit Hold'em betting for one hand, as a pure state machine (no cards inside: the cards come
 * from the protocol layer, see table.ts). All functions return new state, inputs are never mutated.
 *
 * Seats are in deal order: index 0 is left of the button, the button is last.
 * - Blinds: small blind deal[0], big blind deal[1]; heads-up the button (deal[1]) posts the small
 *   blind and acts first preflop, deal[0] posts the big blind and acts first after the flop.
 * - Minimum bet = big blind. Minimum raise = the last full bet or raise on this street.
 * - An all-in smaller than a full raise does not reopen betting for frogs who already acted: they
 *   may call or fold, unless the raises since they acted add up to a full raise.
 */
export type ActKind = "fold" | "check" | "call" | "bet" | "raise" | "allin";
export const ACT_KINDS: readonly ActKind[] = ["fold", "check", "call", "bet", "raise", "allin"];

export interface Action {
  a: ActKind;
  /** total committed on this street after the action (required for bet and raise) */
  to?: number;
}

export interface BetSeat {
  id: string;
  /** glints behind (not yet in the pot) */
  stack: number;
  /** committed on this street */
  street: number;
  /** committed in this hand (all streets) */
  total: number;
  folded: boolean;
  allIn: boolean;
  /** acted on this street since the last full raise reopened the action */
  acted: boolean;
  /** the price (highest street commitment) right after this frog last acted (reopen rule) */
  facedAt: number;
}

export type Street = 0 | 1 | 2 | 3;
export const STREET_NAMES = ["preflop", "flop", "turn", "river"] as const;

export interface BetState {
  seats: BetSeat[];
  blinds: [number, number];
  street: Street;
  /** highest street commitment */
  toCall: number;
  /** size of the last full bet/raise on this street */
  minRaise: number;
  /** index of the frog to act, -1 when the street is closed */
  actor: number;
  /** id of the last frog that bet or raised on this street */
  aggressor: string | null;
  /** id of the last frog that bet or raised on the river (showdown order, bluff detection) */
  riverAggressor: string | null;
  /** accepted actions so far in this hand */
  seq: number;
}

export interface Legal {
  fold: boolean;
  check: boolean;
  call: number; // glints to put in for a call, 0 when no call is possible
  /** bet or raise: allowed `to` range, null when not allowed */
  raise: { kind: "bet" | "raise"; min: number; max: number } | null;
  allin: number; // `to` of an all-in, 0 when not allowed
}

const cloneSeats = (s: readonly BetSeat[]) => s.map((x) => ({ ...x }));

export const live = (st: BetState) => st.seats.filter((s) => !s.folded);
const canAct = (s: BetSeat) => !s.folded && !s.allIn;

function needsAction(st: BetState, s: BetSeat): boolean {
  return canAct(s) && (!s.acted || s.street < st.toCall);
}

function post(s: BetSeat, amount: number) {
  const p = Math.min(amount, s.stack);
  s.stack -= p;
  s.street += p;
  s.total += p;
  if (s.stack === 0) s.allIn = true;
}

/** Start a hand: post blinds, preflop to act. `seats` in deal order with their starting stacks. */
export function startBetting(seats: readonly { id: string; stack: number }[], blinds: [number, number]): BetState {
  if (seats.length < 2) throw new Error("need 2 seats");
  const ss: BetSeat[] = seats.map((s) => ({
    id: s.id,
    stack: s.stack,
    street: 0,
    total: 0,
    folded: false,
    allIn: false,
    acted: false,
    facedAt: 0,
  }));
  const n = ss.length;
  const sbI = n === 2 ? 1 : 0;
  const bbI = n === 2 ? 0 : 1;
  post(ss[sbI]!, blinds[0]);
  post(ss[bbI]!, blinds[1]);
  const st: BetState = {
    seats: ss,
    blinds,
    street: 0,
    toCall: blinds[1],
    minRaise: blinds[1],
    actor: -1,
    aggressor: null,
    riverAggressor: null,
    seq: 0,
  };
  const first = n === 2 ? 1 : 2 % n;
  st.actor = nextActor(st, first - 1);
  return st;
}

export function blindSeats(n: number): { sb: number; bb: number } {
  return n === 2 ? { sb: 1, bb: 0 } : { sb: 0, bb: 1 };
}

/** first seat after `from` (cyclic) that needs to act, -1 if none or only one frog is left */
function nextActor(st: BetState, from: number): number {
  if (live(st).length < 2) return -1;
  const n = st.seats.length;
  // a lone frog that can still bet and already matches the price has nobody to bet against
  const actors = st.seats.filter(canAct);
  if (actors.length === 1) {
    const top = Math.max(0, ...st.seats.filter((s) => !s.folded && s !== actors[0]).map((s) => s.street));
    if (actors[0]!.street >= Math.min(st.toCall, top)) return -1;
  }
  if (actors.length === 0) return -1;
  for (let i = 1; i <= n; i++) {
    const j = (((from + i) % n) + n) % n;
    if (needsAction(st, st.seats[j]!)) return j;
  }
  return -1;
}

export function legal(st: BetState): Legal | null {
  if (st.actor < 0) return null;
  const s = st.seats[st.actor]!;
  const owe = Math.max(0, st.toCall - s.street);
  const max = s.street + s.stack;
  const mayRaise = !s.acted || st.toCall - s.facedAt >= st.minRaise;
  const othersCanAct = st.seats.some((o) => o !== s && canAct(o));
  let raise: Legal["raise"] = null;
  const kind = st.toCall === 0 ? "bet" : "raise";
  const min = st.toCall === 0 ? st.blinds[1] : st.toCall + st.minRaise;
  if (mayRaise && othersCanAct && max > min) raise = { kind, min, max: max - 1 };
  // all-in: always possible as a call; as a raise only when raising is allowed and someone can answer
  const allinTo = max > st.toCall && !(mayRaise && othersCanAct) ? 0 : max;
  return {
    fold: true,
    check: owe === 0,
    call: owe > 0 ? Math.min(owe, s.stack) : 0,
    raise,
    allin: allinTo,
  };
}

export type ActResult = { ok: true; st: BetState } | { ok: false; reason: string };

export function act(st0: BetState, id: string, action: Action): ActResult {
  if (st0.actor < 0) return { ok: false, reason: "no action expected" };
  const seats = cloneSeats(st0.seats);
  const st: BetState = { ...st0, seats };
  const i = st.actor;
  const s = seats[i]!;
  if (s.id !== id) return { ok: false, reason: "not your turn" };
  const lg = legal(st0)!;
  const owe = Math.max(0, st.toCall - s.street);
  const to = action.to;
  if (to !== undefined && (!Number.isInteger(to) || to < 0)) return { ok: false, reason: "bad amount" };
  switch (action.a) {
    case "fold":
      if (to !== undefined) return { ok: false, reason: "bad amount" };
      s.folded = true;
      break;
    case "check":
      if (!lg.check || (to !== undefined && to !== s.street)) return { ok: false, reason: "cannot check" };
      break;
    case "call": {
      if (lg.call === 0) return { ok: false, reason: "nothing to call" };
      const after = s.street + Math.min(owe, s.stack);
      if (to !== undefined && to !== after) return { ok: false, reason: "bad amount" };
      post(s, owe);
      break;
    }
    case "bet":
    case "raise": {
      if (!lg.raise || lg.raise.kind !== action.a) return { ok: false, reason: "cannot " + action.a };
      if (to === undefined || to < lg.raise.min || to > lg.raise.max) return { ok: false, reason: "bad amount" };
      const size = to - st.toCall;
      post(s, to - s.street);
      reopen(st, s, to, size);
      break;
    }
    case "allin": {
      const max = s.street + s.stack;
      if (s.stack === 0) return { ok: false, reason: "no glints" };
      if (to !== undefined && to !== max) return { ok: false, reason: "bad amount" };
      if (max > st.toCall && lg.allin === 0) return { ok: false, reason: "cannot raise" };
      post(s, s.stack);
      if (max > st.toCall) {
        const size = max - st.toCall;
        if (st.toCall === 0 ? max >= st.blinds[1] : size >= st.minRaise) reopen(st, s, max, size);
        else {
          // short all-in: the price goes up, but frogs who already acted may only call or fold
          st.toCall = max;
          st.aggressor = s.id;
          if (st.street === 3) st.riverAggressor = s.id;
        }
      }
      break;
    }
    default:
      return { ok: false, reason: "unknown action" };
  }
  s.acted = true;
  s.facedAt = st.toCall;
  st.seq = st0.seq + 1;
  st.actor = nextActor(st, i);
  return { ok: true, st };
}

function reopen(st: BetState, s: BetSeat, to: number, size: number) {
  st.minRaise = Math.max(st.toCall === 0 ? st.blinds[1] : st.minRaise, size);
  st.toCall = to;
  st.aggressor = s.id;
  if (st.street === 3) st.riverAggressor = s.id;
  for (const o of st.seats) if (o !== s && canAct(o)) o.acted = false;
}

/** the street is over (nobody needs to act) */
export const streetClosed = (st: BetState) => st.actor < 0;
/** only one frog has not folded */
export const wonByFold = (st: BetState) => live(st).length === 1;
/** fewer than two frogs can still bet: the rest of the board just runs out */
export const runout = (st: BetState) => st.seats.filter(canAct).length < 2;

/** Move to the next street (after its cards are known). */
export function nextStreet(st0: BetState): BetState {
  if (st0.street >= 3) throw new Error("no street after the river");
  const seats = cloneSeats(st0.seats).map((s) => ({ ...s, street: 0, acted: false, facedAt: 0 }));
  const st: BetState = {
    ...st0,
    seats,
    street: (st0.street + 1) as Street,
    toCall: 0,
    minRaise: st0.blinds[1],
    actor: -1,
    aggressor: null,
  };
  st.actor = runout(st) ? -1 : nextActor(st, -1);
  return st;
}

/** the frog that shows first at the showdown: the last river aggressor, else the first live frog left of the button */
export function showOrder(st: BetState): string[] {
  const n = st.seats.length;
  const start = st.riverAggressor ? st.seats.findIndex((s) => s.id === st.riverAggressor) : 0;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = st.seats[(start + i) % n]!;
    if (!s.folded) out.push(s.id);
  }
  return out;
}
