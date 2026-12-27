/**
 * Hello + digest for late joiners, reloads and E2EE newcomers (the Sorting Socks pattern).
 *
 * Element serves only ~20 events to read_events and new E2EE members cannot read older events,
 * so a frog that joins (or reloads) asks with `hello`, and a peer answers with a digest:
 * - `base`: a table snapshot taken right before a hand start (no running hand, verdicts dropped),
 * - `events`: the accepted chain events after it (the last <= 2 hands, including the running one),
 *   so the newcomer re-folds and re-audits those hands itself,
 * - frog profiles and the Bluff Gallery.
 * Everything is validated; merging only adds. When two bases compete, the one whose fold reaches
 * further (more hands, later cursor) wins, so every client picks the same one.
 */
import { MAX_GALLERY, type Bluff, mergeGallery, parseBluff } from "./gallery";
import {
  CHAIN_TYPES,
  MAX_SEATS,
  type RoomEvent,
  byteSize,
  chainOrder,
  isEventId,
  isHex64,
  isInt,
  isMxid,
  isObj,
  isStr,
  parseChain,
} from "./parse";
import { type Frog, parseFrog } from "./progress";
import { type FoldOptions, type Table, clone, emptyTable, foldTable, step } from "./table";

export const DIGEST_LIMITS = { hands: 2, events: 400, frogs: 60, gallery: MAX_GALLERY, bytes: 60_000 };

export interface Digest {
  v: 1;
  re?: string;
  base: Table | null;
  events: RoomEvent[];
  frogs: Record<string, Frog>;
  gallery: Bluff[];
}

/** what a client keeps per room (localStorage `lockcroak.room.<user>|<room>`) */
export interface RoomCache {
  base: Table | null;
  events: RoomEvent[];
  frogs: Record<string, Frog>;
  gallery: Bluff[];
}

export const emptyCache = (): RoomCache => ({ base: null, events: [], frogs: {}, gallery: [] });

const strip = (t: Table): Table => ({ ...clone(t), verdicts: [] });

/**
 * Fold `events` from `base` and cut the history: the result's base is the snapshot right before
 * the `keepHands`-th last hand start, its events the accepted chain events from there on.
 */
export function rebase(base: Table | null, events: readonly RoomEvent[], opts: FoldOptions, keepHands: number): { base: Table; events: RoomEvent[]; table: Table } {
  const t = base ? clone(base) : emptyTable();
  const raw = new Map<string, RoomEvent>();
  const parsed = [];
  for (const e of events) {
    const p = parseChain(e);
    if (!p || raw.has(p.id) || (t.cursor && chainOrder(p, t.cursor) <= 0)) continue;
    raw.set(p.id, e);
    parsed.push(p);
  }
  parsed.sort(chainOrder);
  const accepted: RoomEvent[] = [];
  const starts: { at: number; snap: Table }[] = [];
  for (const p of parsed) {
    const before = p.ev.t === "hand" && !t.hand ? strip(t) : null;
    if (step(t, p, opts)) {
      if (before) starts.push({ at: accepted.length, snap: before });
      accepted.push(raw.get(p.id)!);
    }
    t.cursor = { id: p.id, ts: p.ts };
  }
  const table = t;
  // keep the running hand plus keepHands finished ones before it at most
  const running = table.hand ? 1 : 0;
  const keep = Math.min(starts.length, keepHands + running);
  if (keep === 0 || keepHands + running === 0) {
    if (running) {
      const s = starts[starts.length - 1]!;
      return { base: s.snap, events: accepted.slice(s.at), table };
    }
    return { base: strip(table), events: [], table };
  }
  const s = starts[starts.length - keep]!;
  return { base: s.snap, events: accepted.slice(s.at), table };
}

export function buildDigest(
  src: { base: Table | null; events: readonly RoomEvent[]; frogs: Record<string, Frog>; gallery: readonly Bluff[] },
  opts: FoldOptions,
  re?: string,
  maxBytes = DIGEST_LIMITS.bytes,
): Digest {
  const frogs = Object.entries(src.frogs)
    .sort((a, b) => b[1].ts - a[1].ts)
    .slice(0, DIGEST_LIMITS.frogs);
  const mk = (keepHands: number, withFrogs: number, withGallery: boolean): Digest => {
    const r = rebase(src.base, src.events, opts, keepHands);
    const d: Digest = {
      v: 1,
      base: r.base,
      events: r.events.slice(-DIGEST_LIMITS.events),
      frogs: Object.fromEntries(frogs.slice(0, withFrogs)),
      gallery: withGallery ? src.gallery.slice(0, DIGEST_LIMITS.gallery) : [],
    };
    if (re) d.re = re;
    return d;
  };
  const tries: [number, number, boolean][] = [
    [2, DIGEST_LIMITS.frogs, true],
    [1, DIGEST_LIMITS.frogs, true],
    [0, DIGEST_LIMITS.frogs, true],
    [0, 20, false],
    [0, 0, false],
  ];
  for (const [h, f, g] of tries) {
    const d = mk(h, f, g);
    if (byteSize(d) <= maxBytes) return d;
  }
  // a running hand too big to send: only the table before it
  const r = rebase(src.base, src.events, opts, 0);
  const d: Digest = { v: 1, base: r.base, events: [], frogs: {}, gallery: [] };
  if (re) d.re = re;
  return d;
}

// ------------------------------------------------------------------ parse

const isRec = (v: unknown, max: number): v is Record<string, unknown> => isObj(v) && Object.keys(v).length <= max;

export function parseTableSnapshot(c: unknown): Table | null {
  if (!isObj(c) || c.v !== 1 || c.hand !== null) return null;
  if (!Array.isArray(c.pads) || c.pads.length !== MAX_SEATS) return null;
  const pads: (string | null)[] = [];
  for (const p of c.pads) {
    if (p !== null && (!isMxid(p) || pads.includes(p))) return null;
    pads.push(p);
  }
  const rec = <T>(v: unknown, ok: (x: unknown) => x is T, max = 500): Record<string, T> | null => {
    if (!isRec(v, max)) return null;
    const out: Record<string, T> = {};
    for (const [k, x] of Object.entries(v)) {
      if (!isMxid(k) || !ok(x)) return null;
      out[k] = x;
    }
    return out;
  };
  const stacks = rec(c.stacks, (x): x is number => isInt(x, 0, 1e9));
  const out = rec(c.out, (x): x is true => x === true);
  const ban = rec(c.ban, (x): x is { hands: number; until: number } => isObj(x) && isInt(x.hands, 0, 10) && isInt(x.until, 0) && Object.keys(x).length === 2);
  const refills = rec(c.refills, (x): x is number => isInt(x, 0, 1e7));
  const timeouts = rec(c.timeouts, (x): x is number => isInt(x, 0, 100));
  const pending = rec(c.pending, (x): x is "leave" | "out" => x === "leave" || x === "out");
  if (!stacks || !out || !ban || !refills || !timeouts || !pending) return null;
  for (const p of pads) if (p && stacks[p] === undefined) return null;
  if (!isInt(c.buttonPad, -1, MAX_SEATS - 1) || !(c.verdictHash === "genesis" || isHex64(c.verdictHash)) || !isInt(c.hands, 0, 1e9)) return null;
  let cursor: Table["cursor"] = null;
  if (c.cursor !== null) {
    if (!isObj(c.cursor) || !isEventId(c.cursor.id) || !isInt(c.cursor.ts, 0)) return null;
    cursor = { id: c.cursor.id, ts: c.cursor.ts };
  }
  if (!Array.isArray(c.verdicts) || c.verdicts.length !== 0) return null;
  return {
    v: 1,
    pads,
    stacks,
    out,
    ban: Object.fromEntries(Object.entries(ban).map(([k, b]) => [k, { hands: b.hands, until: b.until }])),
    refills,
    timeouts,
    pending,
    buttonPad: c.buttonPad,
    verdictHash: c.verdictHash as string,
    hand: null,
    verdicts: [],
    hands: c.hands,
    cursor,
  };
}

export function parseRoomEvent(e: unknown): RoomEvent | null {
  if (!isObj(e) || !(CHAIN_TYPES as readonly string[]).includes(e.type as string)) return null;
  if (!isMxid(e.sender) || !isEventId(e.event_id) || !isInt(e.ts, 0) || !isObj(e.content)) return null;
  if (e.state_key !== undefined) return null;
  return { type: e.type as string, sender: e.sender, content: e.content, event_id: e.event_id, ts: e.ts };
}

export function parseDigest(c: unknown, maxBytes = 65_536): Digest | null {
  if (!isObj(c) || c.v !== 1 || byteSize(c) > maxBytes) return null;
  if (c.re !== undefined && !isEventId(c.re)) return null;
  let base: Table | null = null;
  if (c.base !== null) {
    base = parseTableSnapshot(c.base);
    if (!base) return null;
  }
  if (!Array.isArray(c.events) || c.events.length > DIGEST_LIMITS.events) return null;
  const events: RoomEvent[] = [];
  for (const e of c.events) {
    const p = parseRoomEvent(e);
    if (p) events.push(p);
  }
  if (!isRec(c.frogs, DIGEST_LIMITS.frogs)) return null;
  const frogs: Record<string, Frog> = {};
  for (const [k, f] of Object.entries(c.frogs)) {
    const p = parseFrog(f);
    if (isMxid(k) && p) frogs[k] = p;
  }
  if (!Array.isArray(c.gallery) || c.gallery.length > DIGEST_LIMITS.gallery) return null;
  const gallery = c.gallery.map(parseBluff).filter((b): b is Bluff => !!b);
  const d: Digest = { v: 1, base, events, frogs, gallery };
  if (typeof c.re === "string" && isStr(c.re)) d.re = c.re;
  return d;
}

// ------------------------------------------------------------------ merge

/**
 * Base ranking: first the hands this client folded and audited itself from events, then the total
 * hand count, then the later cursor; a real base beats "no base" on a full tie.
 * Limit (v0.1, see SECURITY.md): a digest is a copy made by a peer. The widget API gives no event
 * signatures, so a hostile peer could fabricate a digest; preferring verified hands over a claimed
 * count makes a bare fake snapshot lose against any digest that carries real hands.
 */
function reach(t: Table, base: Table | null): [number, number, number, string] {
  return [t.hands - (base?.hands ?? 0), t.hands, t.cursor?.ts ?? -1, t.cursor?.id ?? ""];
}

const cmp = (a: readonly (number | string)[], b: readonly (number | string)[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]! ? 1 : -1;
  return 0;
};

export function pickBase(cands: readonly (Table | null)[], events: readonly RoomEvent[], opts: FoldOptions): Table | null {
  let best: Table | null = null;
  let bestR: [number, number, number, string] | null = null;
  const seen = new Set<string>();
  for (const b of cands) {
    const key = b ? JSON.stringify(b) : "null";
    if (seen.has(key)) continue;
    seen.add(key);
    const r = reach(foldTable(events, opts, b ?? undefined), b);
    const c = bestR ? cmp(r, bestR) : 1;
    if (c > 0 || (c === 0 && best === null && b !== null)) {
      best = b;
      bestR = r;
    }
  }
  return best;
}

export interface MergeResult {
  cache: RoomCache;
  events: number;
  frogs: number;
  gallery: number;
  base: boolean;
}

/**
 * Add a digest to the cache: events by id, a frog only when its `ts` is newer (your own frog only
 * when you have none), the gallery by hand id, and the base that reaches furthest.
 */
export function mergeDigest(local: RoomCache, d: Digest, me: string, opts: FoldOptions): MergeResult {
  const ids = new Set(local.events.map((e) => e.event_id));
  const events = local.events.slice();
  let nEv = 0;
  for (const e of d.events) {
    if (ids.has(e.event_id)) continue;
    ids.add(e.event_id);
    events.push(e);
    nEv++;
  }
  const frogs = { ...local.frogs };
  let nFr = 0;
  for (const [k, f] of Object.entries(d.frogs)) {
    const have = frogs[k];
    if (k === me ? !have : !have || f.ts > have.ts) {
      frogs[k] = f;
      nFr++;
    }
  }
  const gallery = mergeGallery(local.gallery, d.gallery);
  const nGa = gallery.filter((g) => !local.gallery.some((x) => x.hand === g.hand)).length;
  const base = pickBase([local.base, d.base], events, opts);
  return {
    cache: { base, events, frogs, gallery },
    events: nEv,
    frogs: nFr,
    gallery: nGa,
    base: base !== local.base,
  };
}

/** keep the cache small: re-base once it holds more than `maxEvents` events */
export function compact(c: RoomCache, opts: FoldOptions, maxEvents = 1500): RoomCache {
  if (c.events.length <= maxEvents) return c;
  const r = rebase(c.base, c.events, opts, DIGEST_LIMITS.hands);
  return { ...c, base: r.base, events: r.events };
}

/** ranked responder delay (Sorting Socks): rank by user id among recently active frogs, max rank 4 */
export function responderDelay(me: string, active: readonly string[], jitter: number, maxRank = 4): number | null {
  const peers = [...new Set([...active, me])].sort();
  const rank = peers.indexOf(me);
  if (rank > maxRank) return null;
  return 500 + rank * 2500 + Math.floor(jitter * 700);
}
