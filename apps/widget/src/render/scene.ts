/**
 * The scene: a plain snapshot of what the pond shows, built from the folded table. The renderer
 * diffs two scenes to know what to animate (a padlock snapped on, the jar was shaken, a key turned,
 * a card flipped, pebbles moved, the pond told all). Pure: no DOM, no Pixi.
 */
import { type Card, type Phase, type ShareStreet, type Verdict, MAX_SEATS, live } from "@lockcroak/sim";

export interface SceneSeat {
  pad: number;
  mxid: string | null;
  name: string;
  color: number;
  hat: number;
  stack: number;
  /** committed on the current street */
  street: number;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  out: boolean;
  button: boolean;
  me: boolean;
  /** face-up cards (showdown or the audit) */
  shown: Card[] | null;
}

export interface Scene {
  hand: string | null;
  phase: Phase | null;
  seats: SceneSeat[];
  mePad: number;
  board: Card[];
  pots: number[];
  keys: string[];
  shuffles: string[];
  shares: Partial<Record<ShareStreet, string[]>>;
  acts: { id: string; mxid: string; a: string; to?: number; timeout?: boolean }[];
  actor: string | null;
  /** server-time deadlines of the current wait */
  grace: number | null;
  deadline: number | null;
  hole: Card[] | null;
  /** the newest verdict this session saw arrive */
  verdict: Verdict | null;
  four: boolean;
}

export interface SceneSource {
  me: string;
  table: import("@lockcroak/sim").Table;
  name(uid: string): string;
  colorOf(uid: string): number;
  hatOf(uid: string): number;
  hole: Card[] | null;
  verdict: Verdict | null;
  wait: { grace?: number; deadline: number } | null;
  four: boolean;
}

export function buildScene(src: SceneSource): Scene {
  const t = src.table;
  const h = t.hand;
  const v = src.verdict;
  const mePad = t.pads.indexOf(src.me);
  const seats: SceneSeat[] = [];
  for (let p = 0; p < MAX_SEATS; p++) {
    const m = t.pads[p] ?? null;
    const bs = m && h ? h.bet.seats.find((s) => s.id === m) : undefined;
    let shown: Card[] | null = null;
    if (m && h && h.shown[m]) shown = h.shown[m]!;
    else if (m && !h && v && v.cards && v.seats.includes(m)) {
      const s = v.seats.indexOf(m);
      const c0 = v.cards[2 * s], c1 = v.cards[2 * s + 1];
      if (c0 != null && c1 != null) shown = [c0, c1];
    }
    seats.push({
      pad: p,
      mxid: m,
      name: m ? src.name(m) : "",
      color: m ? src.colorOf(m) : 0,
      hat: m ? src.hatOf(m) : 0,
      stack: m ? (bs ? bs.stack : t.stacks[m] ?? 0) : 0,
      street: bs ? bs.street : 0,
      inHand: !!bs,
      folded: !!bs?.folded,
      allIn: !!bs?.allIn,
      out: !!m && !!t.out[m],
      button: !!m && (h ? h.button === m : t.pads[t.buttonPad] === m),
      me: m === src.me,
      shown,
    });
  }
  let pots: number[] = [];
  if (h) {
    const total = h.bet.seats.reduce((a, s) => a + s.total - s.street, 0);
    pots = total > 0 ? [total] : [];
  } else if (v?.payout) pots = [];
  const shares: Scene["shares"] = {};
  if (h) for (const [st, got] of Object.entries(h.shares)) shares[st as ShareStreet] = Object.keys(got ?? {});
  return {
    hand: h?.id ?? null,
    phase: h?.phase ?? null,
    seats,
    mePad,
    board: h ? h.board.slice() : v ? v.board.slice() : [],
    pots,
    keys: h ? h.seats.filter((m) => h.keys[m]) : [],
    shuffles: h ? h.shuffles.map((s) => s.mxid) : [],
    shares,
    acts: h ? h.acts.map((a) => ({ id: a.id, mxid: a.mxid, a: a.a, ...(a.to !== undefined ? { to: a.to } : {}), ...(a.timeout ? { timeout: true } : {}) })) : [],
    actor: h && h.phase === "bet" && h.bet.actor >= 0 ? h.bet.seats[h.bet.actor]!.id : null,
    grace: src.wait?.grace ?? null,
    deadline: src.wait?.deadline ?? null,
    hole: src.hole,
    verdict: v,
    four: src.four,
  };
}

/** what changed between two scenes, for the animations */
export interface SceneDiff {
  newHand: boolean;
  locks: string[];
  shakes: string[];
  keyTurns: string[];
  flips: Card[];
  acts: Scene["acts"];
  verdict: Verdict | null;
}

export function diffScene(a: Scene | null, b: Scene): SceneDiff {
  const d: SceneDiff = { newHand: false, locks: [], shakes: [], keyTurns: [], flips: [], acts: [], verdict: null };
  if (!a) return d;
  if (b.hand && a.hand !== b.hand) d.newHand = true;
  const same = !!b.hand && a.hand === b.hand;
  d.locks = b.keys.filter((m) => !same || !a.keys.includes(m));
  d.shakes = b.shuffles.slice(same ? a.shuffles.length : 0);
  for (const [st, ms] of Object.entries(b.shares)) {
    const had = same ? a.shares[st as ShareStreet] ?? [] : [];
    for (const m of ms ?? []) if (!had.includes(m)) d.keyTurns.push(m);
  }
  if (b.hand) d.flips = b.board.filter((c) => !same || !a.board.includes(c));
  d.acts = b.acts.filter((x) => !same || !a.acts.some((y) => y.id === x.id));
  if (b.verdict && b.verdict.hand !== a.verdict?.hand) d.verdict = b.verdict;
  return d;
}

/** live frogs left in the running hand */
export const liveCount = (t: import("@lockcroak/sim").Table) => (t.hand ? live(t.hand.bet).length : 0);
