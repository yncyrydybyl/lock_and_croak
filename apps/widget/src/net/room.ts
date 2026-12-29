/**
 * The room: Matrix (widget API), local (BroadcastChannel + localStorage, for dev, tests and opening
 * the URL outside a Matrix client) or memory (practice ponds: bots on this device, never sent).
 *
 * Room data model (GAME.md §6.3, all under io.lock_and_croak.*):
 *   frog     state, state_key = own mxid (timeline fallback): profile (look, level, medals, ...)
 *   seat, hand, key, shuffle, share, act, reveal, claim   timeline: the table's event chain
 *   hello    timeline: "I just opened the game and miss data, please send a digest"
 *   digest   timeline: what a client knows (table snapshot + the last hands' events + frogs +
 *            Bluff Gallery), so late joiners, reloads and E2EE newcomers catch up (state.ts).
 *
 * Read only: m.room.member (names, joins), m.room.power_levels (state or timeline for the frog).
 * Plus, only in Element Web/Desktop: io.element.widgets.layout (state, key "") to maximise.
 * Capability list: net/capabilities.ts (one source, tested against CAPABILITIES.md).
 */
import { WidgetApi, WidgetApiToWidgetAction, type IWidgetApiRequest, type IRoomEvent } from "matrix-widget-api";
import { EV } from "@lockcroak/sim";
import { clientIdOf, MEMBER, startCapabilities } from "./capabilities";
import { t } from "../i18n";

export interface RoomEvent {
  type: string;
  sender: string;
  content: Record<string, unknown>;
  event_id: string;
  /** origin_server_ts */
  ts: number;
  state_key?: string;
}

export interface Room {
  readonly mode: "matrix" | "local" | "memory";
  readonly me: string;
  readonly widgetId: string;
  readonly clientId: string;
  /** Room id from the URL ("local" offline). Keys the per-room save and every proof. */
  readonly roomId: string;
  myName: string;
  ready: Promise<boolean>;
  readState(type: string, stateKey?: string): Promise<RoomEvent[]>;
  readTimeline(type: string, limit: number): Promise<RoomEvent[]>;
  sendState(type: string, key: string, content: object): Promise<void>;
  send(type: string, content: object): Promise<{ event_id: string }>;
  onEvent(cb: (e: RoomEvent) => void): void;
  names: Map<string, string>;
  onLanguage?: (cb: (lang?: string) => void) => void;
  /** Matrix only: whether the client approved a capability */
  has?: (cap: string) => boolean;
  /** Matrix only: ask for more capabilities later (MSC2974) */
  requestMore?: (caps: string[]) => Promise<boolean>;
  /** Matrix only: a Marcade host action (io.marcade.medal / io.marcade.progress) */
  marcade?: (action: string, data: object) => Promise<unknown>;
  close?: () => void;
  /** i18n key of a problem the player must see (e.g. "noWidgetSettings": offline although framed) */
  warning?: string;
}

export const toEv = (e: IRoomEvent | Record<string, unknown>): RoomEvent | null => {
  const o = e as Record<string, unknown>;
  if (typeof o.type !== "string" || typeof o.sender !== "string") return null;
  const c = o.content;
  return {
    type: o.type,
    sender: o.sender,
    content: (c && typeof c === "object" && !Array.isArray(c) ? c : {}) as Record<string, unknown>,
    event_id: String(o.event_id ?? ""),
    ts: Number(o.origin_server_ts ?? o.ts ?? 0),
    state_key: typeof o.state_key === "string" ? o.state_key : undefined,
  };
};

/**
 * Keeps only the newest event per (type, state_key) by origin_server_ts. Hosts answer read_events
 * for state in different orders: Element sends the current state, next.marcade.app (rust-sdk)
 * returns history from /messages newest first, old m.room.power_levels included. Taking "the last
 * one read" then picked the oldest. Same ts: the later one in the list wins (a stable choice).
 */
export function latestState(events: RoomEvent[]): RoomEvent[] {
  const m = new Map<string, RoomEvent>();
  for (const e of events) {
    if (e.state_key === undefined) continue;
    const k = `${e.type}\u0000${e.state_key}`;
    const cur = m.get(k);
    if (!cur || e.ts >= cur.ts) m.set(k, e);
  }
  return [...m.values()];
}

// ---------------------------------------------------------------- sending with 429 backoff

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** milliseconds to wait when `e` is a rate limit (HTTP 429 / M_LIMIT_EXCEEDED), null otherwise */
export function rateLimitDelay(e: unknown, attempt: number): number | null {
  let s = "";
  try { s = `${String(e)} ${JSON.stringify(e)}`; } catch { s = String(e); }
  if (!/429|M_LIMIT_EXCEEDED|rate.?limit/i.test(s)) return null;
  const m = /retry_after_ms"?\s*:\s*(\d+)/.exec(s);
  const base = m ? Number(m[1]) : 1000 * 2 ** attempt;
  return Math.min(30_000, Math.max(250, base));
}

/**
 * Sends one event after the other (the chain is order sensitive) and backs off on rate limits:
 * the server's retry_after_ms when given, else 1 s, 2 s, 4 s ... (at most 6 tries).
 */
export class SendQueue {
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private wait: (ms: number) => Promise<unknown> = sleep, private tries = 6) {}
  run<T>(f: () => Promise<T>): Promise<T> {
    const go = async (): Promise<T> => {
      for (let i = 0; ; i++) {
        try { return await f(); } catch (e) {
          const d = rateLimitDelay(e, i);
          if (d === null || i >= this.tries - 1) throw e;
          await this.wait(d);
        }
      }
    };
    const p = this.tail.then(go, go);
    this.tail = p.catch(() => undefined);
    return p;
  }
}

// ---------------------------------------------------------------- Matrix

/** the part of WidgetApi MatrixRoom uses (a fake in tests) */
export type WidgetApiLike = Pick<WidgetApi,
  "requestCapability" | "requestCapabilities" | "updateRequestedCapabilities" | "hasCapability" | "on" | "once" | "start"
  | "sendContentLoaded" | "readStateEvents" | "readRoomEvents" | "sendStateEvent" | "sendRoomEvent"> & {
  transport: {
    send(action: string, data: Record<string, unknown>): Promise<unknown>;
    reply(req: IWidgetApiRequest, data: Record<string, unknown>): void;
    timeoutSeconds: number;
    /** the widget id; without one in the URL matrix-widget-api adopts the first request's */
    readonly widgetId?: string | null;
    stop?(): void;
  };
};

/** the URL template variables the widget needs from the host (CAPABILITIES.md) */
export type Setting = "widgetId" | "userId" | "roomId";

export class MatrixRoom implements Room {
  readonly mode = "matrix" as const;
  readonly clientId: string;
  readonly requested: string[];
  /** settings the widget URL did not carry (a bare URL without the query template) */
  readonly missing: Setting[];
  private _me: string;
  private _roomId: string;
  private _widgetId: string;
  /** resolves true on the first request from the host (it speaks the widget API) */
  private heard: Promise<boolean>;
  private hear: (ok: boolean) => void = () => undefined;
  myName: string;
  ready: Promise<boolean>;
  names = new Map<string, string>();
  private subs: ((e: RoomEvent) => void)[] = [];
  /** events that arrive before anybody listens (Element's one update_state push) */
  private buf: RoomEvent[] | null = [];
  private langSubs: ((l?: string) => void)[] = [];
  private q = new SendQueue();

  /** Must run synchronously at module load: Element sends its capabilities request once, on iframe load. */
  constructor(private api: WidgetApiLike, q: URLSearchParams) {
    // the Marcade Player's own template uses the matrix_* names
    this._me = q.get("userId") ?? q.get("matrix_user_id") ?? "";
    this.myName = q.get("displayName") ?? q.get("matrix_display_name") ?? this._me;
    this._widgetId = q.get("widgetId") ?? q.get("matrix_widget_id") ?? "";
    this.clientId = clientIdOf(q);
    this._roomId = q.get("roomId") ?? q.get("matrix_room_id") ?? "";
    this.missing = [];
    if (!this._widgetId) this.missing.push("widgetId");
    if (!this._me) this.missing.push("userId");
    if (!this._roomId) this.missing.push("roomId");
    this.heard = new Promise((r) => { this.hear = r; });
    this.requested = startCapabilities(this.clientId);
    for (const c of this.requested) api.requestCapability(c);
    const ack = (ev: CustomEvent<IWidgetApiRequest>) => { this.hear(true); ev.preventDefault(); api.transport.reply(ev.detail, {}); };
    // the host's first request (capabilities) proves it speaks the widget API; WidgetApi answers it
    api.on(`action:${WidgetApiToWidgetAction.Capabilities}`, () => this.hear(true));
    api.on(`action:${WidgetApiToWidgetAction.SendEvent}`, (ev: CustomEvent<IWidgetApiRequest>) => {
      ack(ev);
      const e = toEv(ev.detail.data as unknown as Record<string, unknown>);
      if (e) this.emit(e);
    });
    api.on(`action:${WidgetApiToWidgetAction.UpdateState}`, (ev: CustomEvent<IWidgetApiRequest>) => {
      ack(ev);
      const st = (ev.detail.data as { state?: unknown[] }).state ?? [];
      for (const raw of st) { const e = toEv(raw as Record<string, unknown>); if (e) this.emit(e); }
    });
    api.on(`action:${WidgetApiToWidgetAction.ThemeChange}`, ack);
    api.on(`action:${WidgetApiToWidgetAction.WidgetConfig}`, ack);
    api.on(`action:${WidgetApiToWidgetAction.LanguageChange}`, (ev: CustomEvent<IWidgetApiRequest>) => {
      ack(ev);
      const l = (ev.detail.data as { lang?: string }).lang;
      this.langSubs.forEach((f) => f(l));
    });
    api.transport.timeoutSeconds = 30;
    api.start();
    // without a widget id nothing can be sent before the host's first request names one
    if (this._widgetId) api.sendContentLoaded().catch(() => undefined);
    else void this.heard.then((ok) => { if (ok) api.sendContentLoaded().catch(() => undefined); });
    this.ready = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 60_000);
      api.once("ready", () => { clearTimeout(timer); this.hear(true); resolve(true); });
    });
    void this.ready.then((ok) => { if (ok) void this.loadNames(); });
  }

  get me() { return this._me; }
  get roomId() { return this._roomId; }
  get widgetId() { return this._widgetId || this.api.transport.widgetId || ""; }

  /** did the host send a request within `ms`? (false: nobody speaks the widget API up there) */
  probe(ms: number): Promise<boolean> {
    return Promise.race([this.heard, sleep(ms).then(() => false)]);
  }

  /**
   * Learn the user and room id the URL did not carry: send a hello (a harmless "I just opened the
   * game") and read it back from the room. The host stamps sender and room_id, so this is the same
   * trust as every other event the widget reads. false: not learnt, play offline.
   */
  async identify(tries = 20, every = 500): Promise<boolean> {
    if (this._me && this._roomId) return true;
    if (!(await this.ready)) return false;
    let id = "";
    try { id = (await this.api.sendRoomEvent(EV.hello, { v: 1 })).event_id ?? ""; } catch { return false; }
    if (!id) return false;
    for (let i = 0; i < tries; i++) {
      try {
        const raw = (await this.api.readRoomEvents(EV.hello, 50)) as unknown as Record<string, unknown>[];
        const mine = raw.find((e) => e.event_id === id);
        if (mine && typeof mine.sender === "string") {
          if (!this._me) {
            this._me = mine.sender;
            this.myName = this.names.get(this._me) ?? (this.myName || this._me);
          }
          if (!this._roomId && typeof mine.room_id === "string") this._roomId = mine.room_id;
          return !!(this._me && this._roomId);
        }
      } catch { /* try again */ }
      await sleep(every);
    }
    return false;
  }

  close() { try { this.api.transport.stop?.(); } catch { /* gone */ } }

  marcade(action: string, data: object): Promise<unknown> {
    return this.api.transport.send(action, data as Record<string, unknown>);
  }

  private emit(e: RoomEvent) {
    if (e.type === MEMBER && e.state_key) {
      const n = e.content.displayname;
      if (typeof n === "string" && n) {
        this.names.set(e.state_key, n);
        if (e.state_key === this.me) this.myName = n;
      }
    }
    if (this.buf) { if (this.buf.length < 3000) this.buf.push(e); return; }
    this.subs.forEach((f) => f(e));
  }

  private async loadNames() {
    try {
      for (const e of await this.readState(MEMBER)) {
        const n = e.content.displayname;
        if (e.state_key && typeof n === "string") this.names.set(e.state_key, n);
        if (e.state_key === this.me && typeof n === "string" && n) this.myName = n;
      }
    } catch { /* names are cosmetic */ }
  }

  onLanguage(cb: (l?: string) => void) { this.langSubs.push(cb); }

  async readState(type: string, stateKey?: string) {
    const r = await this.api.readStateEvents(type, 200, stateKey);
    return latestState(r.map(toEv).filter((e): e is RoomEvent => !!e));
  }
  async readTimeline(type: string, limit: number) {
    const r = await this.api.readRoomEvents(type, limit);
    return r.map(toEv).filter((e): e is RoomEvent => !!e && e.state_key === undefined);
  }
  async sendState(type: string, key: string, content: object) {
    await this.q.run(() => this.api.sendStateEvent(type, key, content));
  }
  async send(type: string, content: object) {
    const r = await this.q.run(() => this.api.sendRoomEvent(type, content));
    return { event_id: r.event_id ?? "" };
  }
  onEvent(cb: (e: RoomEvent) => void) {
    this.subs.push(cb);
    const b = this.buf;
    if (b) { this.buf = null; for (const e of b) this.subs.forEach((f) => f(e)); }
  }
  has(cap: string) { return this.api.hasCapability(cap); }
  async requestMore(caps: string[]) {
    try {
      this.api.requestCapabilities(caps);
      await this.api.updateRequestedCapabilities();
    } catch { return false; }
    for (let i = 0; i < 240; i++) {
      if (caps.every((c) => this.api.hasCapability(c))) return true;
      await sleep(500);
    }
    return false;
  }
}

// ---------------------------------------------------------------- local (multi-tab)

export const LOCAL_LOG = "lockcroak.local.log";
export const LOCAL_CHANNEL = "lockcroak";
export const LOCAL_LOG_MAX = 1500;

type Named = RoomEvent & { sender_name?: string };
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export interface LocalOptions {
  storage?: StorageLike;
  channel?: string;
  /** server clock for origin_server_ts (dev `&clock=+90s` shifts it) */
  now?: () => number;
}

/**
 * Local multi-tab room: `?mode=local&name=A` / `&name=B` / `&name=C`. localStorage logs plus a
 * BroadcastChannel. Every tab stamps its own events like a homeserver would; ids are unique, so
 * (ts, id) gives every tab the same order.
 *
 * Each open tab writes only its own log (`lockcroak.local.log.<tab>`, last 1500 events) and the
 * room's history is the merge of all of them. One shared log written by every tab lost events:
 * two tabs that read, append and write it at the same moment overwrite each other, and a tab that
 * reloads then misses its own key or shake.
 */
export class LocalRoom implements Room {
  readonly mode = "local" as const;
  readonly me: string;
  readonly widgetId = "";
  readonly roomId = "local";
  readonly clientId: string;
  myName: string;
  warning?: string;
  ready = Promise.resolve(true);
  names = new Map<string, string>();
  private ch: BroadcastChannel | null = null;
  private subs: ((e: RoomEvent) => void)[] = [];
  private store: StorageLike;
  private now: () => number;
  private lastTs = 0;
  /** this tab's own log key and events (only this tab writes them, so no write is ever lost) */
  private readonly logKey = `${LOCAL_LOG}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  private mine: Named[] = [];

  constructor(q: URLSearchParams, o: LocalOptions = {}) {
    this.store = o.storage ?? localStorage;
    this.now = o.now ?? Date.now;
    this.clientId = clientIdOf(q);
    let name = q.get("name");
    if (!name) {
      name = this.store.getItem("lockcroak.local.name");
      if (!name) {
        name = t("frogName", { n: Math.floor(Math.random() * 900 + 100) });
        this.store.setItem("lockcroak.local.name", name);
      }
    }
    // a generated name follows the language ("Frog 822" / "Frosch 822"); the id stays the same
    const gen = /^(?:Frog|Frosch) (\d{3})$/.exec(name);
    this.myName = (gen ? t("frogName", { n: gen[1]! }) : name).slice(0, 24);
    this.me = `@${(gen ? `frog-${gen[1]}` : name.toLowerCase().replace(/[^a-z0-9]+/g, "-")) || "frog"}:local`;
    this.names.set(this.me, this.myName);
    for (const e of this.log() as Named[]) if (e.sender_name) this.names.set(e.sender, e.sender_name);
    try {
      this.ch = new BroadcastChannel(o.channel ?? LOCAL_CHANNEL);
      this.ch.onmessage = (m: MessageEvent) => {
        const e = m.data as Named;
        if (!e || typeof e.type !== "string") return;
        if (e.sender_name) this.names.set(e.sender, e.sender_name);
        this.subs.forEach((f) => f(e));
      };
    } catch { /* single tab */ }
  }

  /** every tab's log merged, oldest first (the last LOCAL_LOG_MAX events) */
  log(): RoomEvent[] {
    const all: RoomEvent[] = [];
    const seen = new Set<string>();
    for (const k of this.logKeys()) {
      let l: unknown;
      try { l = JSON.parse(this.store.getItem(k) ?? "[]"); } catch { continue; }
      if (!Array.isArray(l)) continue;
      for (const e of l as RoomEvent[]) if (e && typeof e.event_id === "string" && !seen.has(e.event_id)) { seen.add(e.event_id); all.push(e); }
    }
    all.sort((a, b) => a.ts - b.ts || (a.event_id < b.event_id ? -1 : a.event_id > b.event_id ? 1 : 0));
    return all.slice(-LOCAL_LOG_MAX);
  }
  private logKeys(): string[] {
    const ks: string[] = [];
    for (let i = 0; i < this.store.length; i++) {
      const k = this.store.key(i);
      if (k && (k === LOCAL_LOG || k.startsWith(`${LOCAL_LOG}.`))) ks.push(k);
    }
    return ks;
  }
  /** drop other tabs' logs that hold nothing newer than the merged window (closed or reloaded tabs) */
  private prune() {
    const keys = this.logKeys().filter((k) => k !== this.logKey);
    if (keys.length < 8) return;
    const l = this.log();
    const cut = l.length >= LOCAL_LOG_MAX ? l[0]!.ts : -Infinity;
    for (const k of keys) {
      let newest = -Infinity;
      try { for (const e of JSON.parse(this.store.getItem(k) ?? "[]") as RoomEvent[]) newest = Math.max(newest, e.ts); } catch { /* broken: drop */ }
      if (newest < cut || newest === -Infinity) this.store.removeItem(k);
    }
  }
  private stamp(): number {
    // strictly rising per tab, so own events keep their send order
    const t = Math.max(this.now(), this.lastTs + 1);
    this.lastTs = t;
    return t;
  }
  private append(e: Named) {
    e.sender_name = this.myName;
    this.mine.push(e);
    if (this.mine.length > LOCAL_LOG_MAX) this.mine = this.mine.slice(-LOCAL_LOG_MAX);
    try { this.store.setItem(this.logKey, JSON.stringify(this.mine)); } catch { /* full: the channel still delivers */ }
    if (this.mine.length % 100 === 1) { try { this.prune(); } catch { /* best effort */ } }
    this.ch?.postMessage(e);
    // own echo, like a Matrix client delivers the remote echo
    queueMicrotask(() => this.subs.forEach((f) => f(e)));
  }
  async readState(type: string, stateKey?: string) {
    const latest = new Map<string, RoomEvent>();
    for (const e of this.log()) if (e.type === type && e.state_key !== undefined && (stateKey === undefined || e.state_key === stateKey)) latest.set(e.state_key, e);
    return [...latest.values()];
  }
  async readTimeline(type: string, limit: number) {
    return this.log().filter((e) => e.type === type && e.state_key === undefined).slice(-limit).reverse();
  }
  async sendState(type: string, key: string, content: object) {
    this.append({ type, sender: this.me, content: { ...content } as Record<string, unknown>, event_id: newId(), ts: this.stamp(), state_key: key });
  }
  async send(type: string, content: object) {
    const e = { type, sender: this.me, content: JSON.parse(JSON.stringify(content)) as Record<string, unknown>, event_id: newId(), ts: this.stamp() };
    this.append(e);
    return { event_id: e.event_id };
  }
  onEvent(cb: (e: RoomEvent) => void) { this.subs.push(cb); }
  close() { this.ch?.close(); this.ch = null; }
}

// ---------------------------------------------------------------- memory (practice)

/**
 * A room that lives in memory only: the practice pond. Bots post as themselves through `post`.
 * Its clock is a counter, so practice hands never wait on real time.
 */
export class MemoryRoom implements Room {
  readonly mode = "memory" as const;
  readonly widgetId = "";
  readonly clientId = "";
  readonly roomId: string;
  ready = Promise.resolve(true);
  names = new Map<string, string>();
  events: RoomEvent[] = [];
  private subs: ((e: RoomEvent) => void)[] = [];
  private n = 0;
  ts = 1_700_000_000_000;

  constructor(readonly me: string, public myName: string, roomId = "practice") {
    this.roomId = roomId;
    this.names.set(me, myName);
  }
  post(sender: string, type: string, content: object, stateKey?: string): RoomEvent {
    this.ts += 1000;
    const e: RoomEvent = { type, sender, content: JSON.parse(JSON.stringify(content)) as Record<string, unknown>, event_id: `$p${String(++this.n).padStart(6, "0")}`, ts: this.ts };
    if (stateKey !== undefined) e.state_key = stateKey;
    this.events.push(e);
    queueMicrotask(() => this.subs.forEach((f) => f(e)));
    return e;
  }
  async readState(type: string) { return latestState(this.events.filter((e) => e.type === type)); }
  async readTimeline(type: string, limit: number) { return this.events.filter((e) => e.type === type && e.state_key === undefined).slice(-limit).reverse(); }
  async sendState(type: string, key: string, content: object) { this.post(this.me, type, content, key); }
  async send(type: string, content: object) { return { event_id: this.post(this.me, type, content).event_id }; }
  onEvent(cb: (e: RoomEvent) => void) { this.subs.push(cb); }
}

let seq = 0;
const newId = () => `$local-${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// ---------------------------------------------------------------- boot

/**
 * Synchronous on purpose (Element sends its capabilities request on iframe load). Inside a frame
 * the game always talks the widget API, also when the URL lost its query template: matrix-widget-api
 * then takes the widget id from the host's first request. That is no weaker than a widget id in the
 * URL: the id is no secret (it is in the room state), and the transport never checked more than it.
 * Whether that worked is decided by resolveRoom() before the game starts.
 */
export function connectRoom(q: URLSearchParams, now?: () => number, win: Window = window): Room {
  const widgetId = q.get("widgetId") ?? q.get("matrix_widget_id");
  if (q.get("mode") !== "local" && win.parent !== win) {
    let origin: string | null = null;
    try { const p = q.get("parentUrl"); if (p) { const o = new URL(p).origin; origin = o !== "null" ? o : null; } } catch { /* keep null */ }
    return new MatrixRoom(newWidgetApi(widgetId || null, origin), q);
  }
  return new LocalRoom(q, now ? { now } : {});
}

/** swapped in tests (jsdom-free) */
export let newWidgetApi = (widgetId: string | null, origin: string | null): WidgetApiLike =>
  new WidgetApi(widgetId, origin) as unknown as WidgetApiLike;
export function _setWidgetApiFactory(f: typeof newWidgetApi) { newWidgetApi = f; }

/** how long a framed widget without its URL settings waits for the host's first request */
export const PROBE_MS = 5000;

/**
 * Before the game starts: a framed widget whose URL lacks its settings (a bare widget URL without
 * the query template) connects anyway when the host answers the widget API and the user and room id
 * can be learnt; otherwise it plays offline and says so loudly instead of silently.
 */
export async function resolveRoom(room: Room, q: URLSearchParams, now?: () => number, probeMs = PROBE_MS): Promise<Room> {
  if (!(room instanceof MatrixRoom) || room.missing.length === 0) return room;
  console.warn("[lockcroak] the widget URL is missing", room.missing.join(", "), "- see CAPABILITIES.md for the URL template");
  if ((await room.probe(probeMs)) && (await room.identify())) return room;
  room.close();
  const local = new LocalRoom(q, now ? { now } : {});
  local.warning = "noWidgetSettings";
  return local;
}
