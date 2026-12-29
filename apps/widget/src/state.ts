/**
 * Store: the room's table (folded from the event chain), every frog's profile, the Bluff Gallery
 * and my own frog. Room play per GAME.md §6:
 *
 * - The table is ONE event chain. Chain events (seat, hand, key, shuffle, share, act, reveal,
 *   claim) are kept by event id and folded by packages/sim in (origin_server_ts, event_id) order;
 *   the first valid event per slot wins, so every client gets the same table whatever order the
 *   events arrived in. New events after the fold's cursor continue the fold; an event that lands
 *   before the cursor (a late arrival, a digest) triggers a full refold from the cached base.
 * - Each frog writes only its own events; stacks, verdicts and the board are derived.
 * - Partial history: a per-room cache in localStorage (`lockcroak.room.<user>|<room>`) plus
 *   hello + digest (ranked responder delay, cancelled by another digest, at most one per 10 s;
 *   hello at most once per 20 s; a digest after a new member joins). Merging only adds.
 *
 * What is saved where (localStorage):
 *   lockcroak.room.<user>|<room>   chain cache (base snapshot + events + frogs + gallery)
 *   lockcroak.frog.<user>|<room>   my frog profile and the hands already credited to it
 */
import {
  CHAIN_TYPES, EV, START_STACK, type Bluff, type FoldOptions, type Frog, type MedalId, type RoomCache, type Table, type Verdict,
  buildDigest, chainOrder, compact, creditBestHand, creditVerdict, detectBluff, emptyCache, evaluate, foldTable, medalsFromVerdict,
  mergeDigest, mergeGallery, newFrog, parseBluff, parseDigest, parseFrog, parseRoomEvent, parseTableSnapshot, responderDelay,
  MAX_MEDALS, type RoomEvent as SimEvent,
} from "@lockcroak/sim";
import type { Jar } from "./jar";
import { CREATE, FROG, MEMBER, POWER } from "./net/capabilities";
import { canSendState, privilegedCreators, type PowerLevels } from "./net/power";
import type { Room, RoomEvent } from "./net/room";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface Timers {
  set(f: () => void, ms: number): unknown;
  clear(h: unknown): void;
}
const realTimers: Timers = { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export interface StoreOptions {
  jar: Jar;
  now?: () => number;
  /** jitter source in [0,1) */
  rand?: () => number;
  storage?: StorageLike | null;
  timers?: Timers;
  /** practice pond: no profile, no medals from verdicts, no digests, nothing saved */
  practice?: boolean;
}

export const HELLO_EVERY_MS = 20_000;
export const DIGEST_EVERY_MS = 10_000;
export const ACTIVE_MS = 15 * 60_000;
export const CACHE_MAX_EVENTS = 600;
const CHAIN = new Set<string>(CHAIN_TYPES);

export type StoreWhy = "load" | "table" | "frogs" | "verdict" | "medal" | "gallery" | "sync" | "error";

export interface MedalNews { id: MedalId; hand: string }

const ord = (e: { ts: number; event_id: string }) => ({ ts: e.ts, id: e.event_id });
/** not a type guard on purpose (a name may look like a user id) */
const isMxid = (s: string) => /^@[^:\s]+:\S+$/.test(s);

export class Store {
  readonly room: Room;
  readonly jar: Jar;
  readonly opts: FoldOptions;
  readonly practice: boolean;
  cache: RoomCache = emptyCache();
  table: Table;
  /** my frog profile (per room) */
  frog: Frog;
  power: PowerLevels | null = null;
  /** origin_server_ts of `power`: hosts deliver state in any order, the newest wins */
  private powerTs = -Infinity;
  /** room version 12+: sender of m.room.create and additional_creators (top power, not in power_levels) */
  creators: Set<string> = new Set();
  loaded = false;
  /** verdicts that came in while this session watched (for animations), newest last */
  fresh: Verdict[] = [];
  medalNews: MedalNews[] = [];
  syncing = false;
  readonly now: () => number;
  private rand: () => number;
  private ls: StorageLike | null;
  private timers: Timers;
  private ids = new Set<string>();
  private pendingEvents: RoomEvent[] = [];
  private foldQueued = false;
  private credited: string[] = [];
  private seenVerdicts = new Set<string>();
  private subs = new Set<(why: StoreWhy) => void>();
  private active = new Map<string, number>();
  private lastHelloAt = -Infinity;
  private lastDigestAt = -Infinity;
  private digestSeenAt = -Infinity;
  private digestTimer: unknown = null;
  private saveTimer: unknown = null;
  private frogTimer: unknown = null;
  private stateBlocked = false;
  private readonly cacheKey: string;
  private readonly frogKey: string;

  constructor(room: Room, o: StoreOptions) {
    this.room = room;
    this.jar = o.jar;
    this.practice = !!o.practice;
    this.opts = { room: room.roomId || "local", protocol: o.jar.protocol };
    this.now = o.now ?? Date.now;
    this.rand = o.rand ?? Math.random;
    this.ls = o.storage === undefined ? (typeof localStorage !== "undefined" ? localStorage : null) : o.storage;
    if (this.practice) this.ls = null;
    this.timers = o.timers ?? realTimers;
    const scope = `${room.me}|${room.roomId}`;
    this.cacheKey = `lockcroak.room.${scope}`;
    this.frogKey = `lockcroak.frog.${scope}`;
    this.table = foldTable([], this.opts);
    this.frog = newFrog(0, defaultColor(room.me));
    const saved = this.read<{ frog?: unknown; credited?: unknown }>(this.frogKey);
    const f = saved ? parseFrog(saved.frog) : null;
    if (f) this.frog = f;
    if (saved && Array.isArray(saved.credited)) this.credited = saved.credited.filter((x): x is string => typeof x === "string").slice(-200);
  }

  on(f: (why: StoreWhy) => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private emit(why: StoreWhy) { this.subs.forEach((f) => { try { f(why); } catch (e) { console.error(e); } }); }

  // ------------------------------------------------------------ names and frogs

  get me() { return this.room.me; }

  name(uid: string): string {
    const n = this.room.names.get(uid);
    if (n && !isMxid(n)) return n.slice(0, 24);
    if (uid === this.me && this.room.myName && !isMxid(this.room.myName)) return this.room.myName.slice(0, 24);
    const fn = this.frogOf(uid)?.name;
    if (fn) return fn;
    return uid.replace(/^@/, "").split(":")[0]!.slice(0, 24);
  }

  frogOf(uid: string): Frog | null {
    return uid === this.me && !this.practice ? this.frog : this.cache.frogs[uid] ?? null;
  }

  colorOf(uid: string): number {
    return this.frogOf(uid)?.look.color ?? defaultColor(uid);
  }

  // ------------------------------------------------------------ load

  async load() {
    this.room.onEvent((e) => this.ingest(e, !this.loaded));
    const c = this.read<unknown>(this.cacheKey);
    if (c) this.restoreCache(c);
    const ok = await this.room.ready;
    const safe = <T>(p: Promise<T[]>) => p.catch(() => [] as T[]);
    if (ok) {
      const reads: Promise<RoomEvent[]>[] = [safe(this.room.readState(FROG)), safe(this.room.readState(POWER, "")), safe(this.room.readState(CREATE, "")), safe(this.room.readTimeline(EV.frog, 100)), safe(this.room.readTimeline(EV.digest, 5))];
      for (const t of CHAIN_TYPES) reads.push(safe(this.room.readTimeline(t, 400)));
      const all = (await Promise.all(reads)).flat();
      // digests first (they bring a base), then the raw events
      for (const e of all.filter((x) => x.type === EV.digest).sort((a, b) => a.ts - b.ts)) this.ingest(e, true);
      for (const e of all) if (e.type !== EV.digest) this.ingest(e, true);
    }
    this.refold(true);
    this.loaded = true;
    // verdicts already in the history are not "fresh", but still credited once
    for (const v of this.table.verdicts) this.seenVerdicts.add(v.hand);
    this.creditAll(true);
    this.emit("load");
    // local tabs too: a tab that reloads may read back a history with holes, like an E2EE newcomer
    if (ok && this.room.mode !== "memory" && this.needsSync()) this.hello();
    if (!this.practice && this.room.mode !== "memory") this.publishFrogSoon(500);
  }

  private read<T>(k: string): T | null {
    if (!this.ls) return null;
    try { const v = this.ls.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
  }
  private write(k: string, v: unknown) {
    if (!this.ls) return;
    try { this.ls.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ }
  }

  /** the cache from localStorage is untrusted too: everything is re-validated */
  private restoreCache(c: unknown) {
    if (!c || typeof c !== "object") return;
    const o = c as Record<string, unknown>;
    const base = o.base === null || o.base === undefined ? null : parseTableSnapshot(o.base);
    const events = Array.isArray(o.events) ? o.events.map(parseRoomEvent).filter((e): e is NonNullable<typeof e> => !!e) : [];
    const frogs: Record<string, Frog> = {};
    if (o.frogs && typeof o.frogs === "object") for (const [k, f] of Object.entries(o.frogs as Record<string, unknown>)) { const p = parseFrog(f); if (p && isMxid(k)) frogs[k] = p; }
    const gallery = Array.isArray(o.gallery) ? o.gallery.map(parseBluff).filter((b): b is Bluff => !!b) : [];
    this.cache = { base, events: events as RoomEvent[], frogs, gallery };
    this.ids = new Set(this.cache.events.map((e) => e.event_id));
  }

  // ------------------------------------------------------------ ingest

  ingest(e: RoomEvent, quiet = false) {
    if (e.sender && e.sender !== this.me && e.type.startsWith("io.lock_and_croak.")) this.active.set(e.sender, this.now());
    if (CHAIN.has(e.type)) {
      if (!e.event_id || e.state_key !== undefined || this.ids.has(e.event_id)) return;
      if (!parseRoomEvent(e)) return;
      this.ids.add(e.event_id);
      this.cache.events.push(e);
      this.pendingEvents.push(e);
      if (!quiet) {
        this.queueFold();
        if (this.loaded && this.orphan(e)) this.hello();
      }
      return;
    }
    switch (e.type) {
      case EV.frog: {
        if (e.state_key !== undefined && e.state_key !== e.sender) return;
        const f = parseFrog(e.content);
        if (!f) return;
        if (e.sender === this.me) {
          // my own profile from the room restores a lost local save (newer wins)
          if (!this.practice && f.ts > this.frog.ts) { this.frog = f; this.saveFrog(); }
          return;
        }
        const cur = this.cache.frogs[e.sender];
        if (cur && cur.ts >= f.ts) return;
        this.cache.frogs[e.sender] = f;
        if (!quiet) { this.emit("frogs"); this.saveSoon(); }
        return;
      }
      case POWER:
        // newest by origin_server_ts, whatever order the host sends them in
        if (e.state_key === "" && e.ts >= this.powerTs) { this.power = e.content; this.powerTs = e.ts; }
        return;
      case CREATE:
        if (e.state_key === "") this.creators = privilegedCreators({ sender: e.sender, content: e.content });
        return;
      case MEMBER:
        if (!quiet && this.loaded && e.state_key && e.state_key !== this.me && e.content.membership === "join") this.scheduleDigest();
        return;
      case EV.hello:
        if (!quiet && this.loaded && e.sender !== this.me) this.scheduleDigest(e.event_id);
        return;
      case EV.digest:
        if (e.sender !== this.me) this.takeDigest(e, quiet);
        return;
    }
  }

  /** a chain event that names a `prev` this client never saw: the chain has a gap */
  private orphan(e: SimEvent): boolean {
    const prev = (e.content as Record<string, unknown>).prev;
    if (e.type === EV.seat || e.type === EV.hand || typeof prev !== "string") return false;
    return !this.ids.has(prev);
  }

  /**
   * The running hand names an event (`prev`) this client never saw: its idea of whose turn it is
   * may be stale, so it must not claim against anyone until a digest filled the hole.
   */
  handGap(): boolean {
    const h = this.table.hand;
    if (!h) return false;
    return this.cache.events.some((e) => (e.content as Record<string, unknown>).hand === h.id && this.orphan(e));
  }

  /**
   * Re-read the latest chain events from the host before acting on a timeout: a client whose host
   * dropped a live event (it happened in next.marcade.app) would otherwise claim against a frog
   * that already answered. Only adds events, through the same validation and order-independent
   * fold as live ones. false: the host refused the read (nothing learnt).
   */
  async catchUp(limit = 30): Promise<boolean> {
    if (this.room.mode === "memory") return true;
    let ok = true;
    const reads = await Promise.all(CHAIN_TYPES.map((t) => this.room.readTimeline(t, limit).catch(() => { ok = false; return [] as RoomEvent[]; })));
    for (const e of reads.flat()) this.ingest(e, true);
    if (this.pendingEvents.length) this.refold(false);
    return ok;
  }

  /** after loading: is anything missing that only the other frogs can tell us? */
  needsSync(): boolean {
    if (!this.cache.base && this.cache.events.length === 0) return true;
    return this.cache.events.some((e) => this.orphan(e));
  }

  // ------------------------------------------------------------ fold

  private queueFold() {
    if (this.foldQueued) return;
    this.foldQueued = true;
    queueMicrotask(() => { this.foldQueued = false; this.refold(false); });
  }

  /** fold now (tests and the UI may call it to flush) */
  refold(full: boolean) {
    const fresh = this.pendingEvents;
    this.pendingEvents = [];
    const cur = this.table.cursor;
    const late = !cur || fresh.some((e) => chainOrder(ord(e), cur) <= 0);
    if (full || late) this.table = foldTable(this.cache.events, this.opts, this.cache.base ?? undefined);
    else if (fresh.length) this.table = foldTable(fresh, this.opts, this.table);
    else return;
    this.afterFold();
  }

  private afterFold() {
    for (const v of this.table.verdicts) {
      if (this.seenVerdicts.has(v.hand)) continue;
      this.seenVerdicts.add(v.hand);
      if (this.loaded) { this.fresh.push(v); if (this.fresh.length > 10) this.fresh.shift(); }
      const b = detectBluff(v);
      if (b) { this.cache.gallery = mergeGallery(this.cache.gallery, [b]); this.emit("gallery"); }
      if (this.loaded) this.emit("verdict");
    }
    this.creditAll(!this.loaded);
    if (this.cache.events.length > CACHE_MAX_EVENTS && !this.table.hand) {
      this.cache = compact(this.cache, this.opts, CACHE_MAX_EVENTS);
      this.ids = new Set(this.cache.events.map((e) => e.event_id));
    }
    this.emit("table");
    this.saveSoon();
  }

  /** credit every verdict I took part in, once per hand (idempotent across reloads) */
  private creditAll(_quiet: boolean) {
    if (this.practice) return;
    let changed = false;
    for (const v of this.table.verdicts) {
      if (!v.seats.includes(this.me) || this.credited.includes(v.hand)) continue;
      this.credited.push(v.hand);
      if (this.credited.length > 200) this.credited.shift();
      let f = creditVerdict(this.frog, v, this.me, Math.max(this.now(), this.frog.ts + 1));
      const mine = v.shown[this.me];
      if (v.kind === "ok" && mine && v.board.length === 5) {
        const hv = evaluate([...mine, ...v.board]);
        f = creditBestHand(f, hv.cat, hv.best, hv.score, f.best ? evaluate(f.best.cards).score : undefined);
      }
      for (const id of medalsFromVerdict(v, this.me, f, this.table)) {
        if (f.medals.includes(id)) continue;
        if (f.medals.length < MAX_MEDALS) f = { ...f, medals: [...f.medals, id] };
        this.medalNews.push({ id: id as MedalId, hand: v.hand });
      }
      this.frog = f;
      changed = true;
    }
    if (changed) {
      this.saveFrog();
      this.publishFrogSoon();
      if (this.medalNews.length) this.emit("medal");
    }
  }

  takeMedalNews(): MedalNews[] { const m = this.medalNews; this.medalNews = []; return m; }

  // ------------------------------------------------------------ my frog

  setLook(look: Partial<Frog["look"]>) {
    this.frog = { ...this.frog, look: { ...this.frog.look, ...look }, ts: Math.max(this.now(), this.frog.ts + 1) };
    this.saveFrog();
    this.publishFrogSoon(300);
    this.emit("frogs");
  }

  private saveFrog() { this.write(this.frogKey, { frog: this.frog, credited: this.credited }); }

  private publishFrogSoon(ms = 1500) {
    if (this.practice || this.room.mode === "memory") return;
    if (this.frogTimer) this.timers.clear(this.frogTimer);
    this.frogTimer = this.timers.set(() => { this.frogTimer = null; void this.publishFrog(); }, ms);
  }

  async publishFrog() {
    const name = this.room.myName && !isMxid(this.room.myName) ? this.room.myName.slice(0, 24) : undefined;
    const content: Frog = { ...this.frog, ...(name ? { name } : {}) };
    const can = canSendState(this.power, this.me, FROG, this.creators);
    if (can !== false && !this.stateBlocked) {
      try { await this.room.sendState(FROG, this.me, content); return; } catch { this.stateBlocked = true; }
    }
    try { await this.room.send(FROG, content); } catch { /* next time */ }
  }

  // ------------------------------------------------------------ sending chain events

  /** send one event of the chain (the echo comes back through ingest) */
  async post(type: string, content: Record<string, unknown>): Promise<string | null> {
    try {
      const r = await this.room.send(type, content);
      return r.event_id || null;
    } catch (e) {
      console.warn("[lockcroak] send failed", type, e);
      this.emit("error");
      return null;
    }
  }

  // ------------------------------------------------------------ hello + digest

  hello() {
    if (this.practice || this.room.mode === "memory") return;
    const now = this.now();
    if (now - this.lastHelloAt < HELLO_EVERY_MS) return;
    this.lastHelloAt = now;
    this.syncing = true;
    this.emit("sync");
    void this.room.send(EV.hello, { v: 1 }).catch(() => undefined);
    this.timers.set(() => { if (this.syncing) { this.syncing = false; this.emit("sync"); } }, 8000);
  }

  activeFrogs(): string[] {
    const now = this.now();
    const out = new Set<string>();
    for (const [m, at] of this.active) if (now - at < ACTIVE_MS) out.add(m);
    for (const m of this.table.pads) if (m && m !== this.me) out.add(m);
    return [...out];
  }

  /** schedule a digest answer (a hello `re`, or a new member); ranked, cancelled by another digest */
  scheduleDigest(re?: string) {
    if (this.practice || this.room.mode === "memory" || this.digestTimer) return;
    if (!this.cache.base && this.cache.events.length === 0 && Object.keys(this.cache.frogs).length === 0) return;
    const at = this.now();
    if (at - this.lastDigestAt < DIGEST_EVERY_MS) return;
    const delay = responderDelay(this.me, this.activeFrogs(), this.rand());
    if (delay === null) return;
    this.digestTimer = this.timers.set(() => {
      this.digestTimer = null;
      if (this.digestSeenAt >= at) return; // someone else answered
      if (this.now() - this.lastDigestAt < DIGEST_EVERY_MS) return;
      this.lastDigestAt = this.now();
      void this.room.send(EV.digest, this.digest(re) as unknown as Record<string, unknown>).catch(() => undefined);
    }, delay);
  }

  /** the digest content this client would send now (pending local events never go in: there are none) */
  digest(re?: string) {
    const frogs = { ...this.cache.frogs };
    if (!this.practice) frogs[this.me] = this.frog;
    return buildDigest({ base: this.cache.base, events: this.cache.events, frogs, gallery: this.cache.gallery }, this.opts, re);
  }

  private takeDigest(e: RoomEvent, quiet: boolean) {
    this.digestSeenAt = this.now();
    if (this.digestTimer) { this.timers.clear(this.digestTimer); this.digestTimer = null; }
    const d = parseDigest(e.content);
    if (!d) return;
    // flush raw events first so the merge ranks bases against everything we have
    const r = mergeDigest(this.cache, d, this.me, this.opts);
    const mineBack = r.cache.frogs[this.me];
    if (mineBack && !this.practice && this.frog.ts === 0) { this.frog = mineBack; this.saveFrog(); }
    delete r.cache.frogs[this.me];
    this.cache = r.cache;
    for (const ev of this.cache.events) this.ids.add(ev.event_id);
    if (this.syncing) { this.syncing = false; this.emit("sync"); }
    if (r.events || r.base) {
      if (!quiet) { this.pendingEvents = []; this.refold(true); }
    }
    if (r.frogs) this.emit("frogs");
    if (r.gallery) this.emit("gallery");
    this.saveSoon();
  }

  // ------------------------------------------------------------ persistence

  private saveSoon() {
    if (!this.ls || this.saveTimer) return;
    this.saveTimer = this.timers.set(() => { this.saveTimer = null; this.saveNow(); }, 1000);
  }
  saveNow() {
    this.write(this.cacheKey, this.cache);
  }

  // ------------------------------------------------------------ views

  stackOf(uid: string): number {
    const h = this.table.hand;
    const s = h?.bet.seats.find((x) => x.id === uid);
    if (s) return s.stack;
    return this.table.stacks[uid] ?? START_STACK;
  }

  lastVerdict(): Verdict | null { return this.table.verdicts[this.table.verdicts.length - 1] ?? null; }

  dispose() {
    for (const t of [this.digestTimer, this.saveTimer, this.frogTimer]) if (t) this.timers.clear(t);
    this.digestTimer = this.saveTimer = this.frogTimer = null;
  }
}

/** a stable default colour for a frog */
export function defaultColor(uid: string): number {
  let h = 7;
  for (const c of uid) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 6;
}

export const isChainType = (t: string) => CHAIN.has(t);
