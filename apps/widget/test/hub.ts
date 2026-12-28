/**
 * Test harness: an in-memory "homeserver" for several widget clients. It stamps every event with a
 * rising origin_server_ts and a unique id, delivers it to every client (the sender gets the remote
 * echo), and can hide history from a client (Element serves ~20 events; E2EE newcomers see none).
 */
import { type Action, type Legal, duty, stateHash } from "@lockcroak/sim";
import { glassJar, type Jar } from "../src/jar";
import type { Room, RoomEvent } from "../src/net/room";
import { Proto } from "../src/proto";
import { Store, type Timers } from "../src/state";

export class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
}

/** timers driven by the hub clock: advance() runs what is due */
export class ManualTimers implements Timers {
  private q: { at: number; f: () => void; id: number }[] = [];
  private n = 0;
  constructor(private clock: { now: number }) {}
  set(f: () => void, ms: number) { const id = ++this.n; this.q.push({ at: this.clock.now + ms, f, id }); return id; }
  clear(h: unknown) { this.q = this.q.filter((x) => x.id !== h); }
  /** run everything due by now (in time order) */
  runDue() {
    for (;;) {
      this.q.sort((a, b) => a.at - b.at || a.id - b.id);
      const x = this.q[0];
      if (!x || x.at > this.clock.now) return;
      this.q.shift();
      x.f();
    }
  }
  get size() { return this.q.length; }
}

export class Hub {
  clock = { now: 1_700_000_000_000 };
  log: RoomEvent[] = [];
  rooms: HubRoom[] = [];
  /** max events a read returns (Element ~20); Infinity = all */
  readCap = Infinity;
  private n = 0;
  /** events held back from delivery (to test arrival order) */
  hold = false;
  held: { to: HubRoom; e: RoomEvent }[] = [];

  post(sender: string, type: string, content: object, stateKey?: string): RoomEvent {
    this.clock.now += 50;
    const e: RoomEvent = { type, sender, content: JSON.parse(JSON.stringify(content)), event_id: `$h${String(++this.n).padStart(5, "0")}`, ts: this.clock.now };
    if (stateKey !== undefined) e.state_key = stateKey;
    this.log.push(e);
    for (const r of this.rooms) {
      if (this.hold) this.held.push({ to: r, e });
      else queueMicrotask(() => r.deliver(e));
    }
    return e;
  }
  release(order: "fifo" | "reverse" = "fifo") {
    const h = order === "reverse" ? this.held.reverse() : this.held;
    this.held = [];
    this.hold = false;
    for (const { to, e } of h) to.deliver(e);
  }
}

export class HubRoom implements Room {
  readonly mode = "matrix" as const;
  readonly widgetId = "w1";
  readonly clientId = "io.element.web";
  readonly roomId = "!pond:example.org";
  ready = Promise.resolve(true);
  names = new Map<string, string>();
  private subs: ((e: RoomEvent) => void)[] = [];
  /** index into hub.log from which this client may read history */
  historyFrom = 0;
  sent: RoomEvent[] = [];
  marcadeCalls: [string, object][] = [];
  constructor(private hub: Hub, readonly me: string, public myName: string) {
    hub.rooms.push(this);
    this.names.set(me, myName);
  }
  deliver(e: RoomEvent) { this.subs.forEach((f) => f(e)); }
  private visible() { return this.hub.log.slice(this.historyFrom); }
  async readState(type: string, stateKey?: string) {
    const m = new Map<string, RoomEvent>();
    for (const e of this.hub.log) if (e.type === type && e.state_key !== undefined && (stateKey === undefined || e.state_key === stateKey)) m.set(e.state_key, e);
    return [...m.values()];
  }
  async readTimeline(type: string, limit: number) {
    return this.visible().filter((e) => e.type === type && e.state_key === undefined).slice(-Math.min(limit, this.hub.readCap)).reverse();
  }
  async sendState(type: string, key: string, content: object) { this.sent.push(this.hub.post(this.me, type, content, key)); }
  async send(type: string, content: object) { const e = this.hub.post(this.me, type, content); this.sent.push(e); return { event_id: e.event_id }; }
  onEvent(cb: (e: RoomEvent) => void) { this.subs.push(cb); }
  async marcade(action: string, data: object) { this.marcadeCalls.push([action, data]); return {}; }
  leave() { this.hub.rooms = this.hub.rooms.filter((r) => r !== this); }
}

export interface Client { name: string; room: HubRoom; store: Store; proto: Proto; timers: ManualTimers; ls: MemStorage; session: MemStorage }

export const mx = (n: string) => `@${n.toLowerCase()}:example.org`;

export async function client(hub: Hub, name: string, o: { ls?: MemStorage; historyFrom?: number; claims?: boolean; jar?: Jar; session?: MemStorage; room?: HubRoom } = {}): Promise<Client> {
  const room = o.room ?? new HubRoom(hub, mx(name), name);
  if (o.historyFrom !== undefined) room.historyFrom = o.historyFrom;
  const timers = new ManualTimers(hub.clock);
  const ls = o.ls ?? new MemStorage();
  const jar = o.jar ?? glassJar();
  let r = name.length * 0.137;
  const rand = () => { r = (r * 9301 + 49297) % 233280 / 233280; return r; };
  const session = o.session ?? new MemStorage();
  const store = new Store(room, { jar, now: () => hub.clock.now, rand, storage: ls, timers });
  const proto = new Proto(store, jar, { claims: o.claims ?? true, session, timers, rand, tickMs: 1000 });
  await store.load();
  return { name, room, store, proto, timers, ls, session };
}

/** let microtasks and the hub deliveries run until nothing changes */
export async function settle(hub: Hub, clients: Client[] = []) {
  for (let i = 0; i < 30; i++) {
    const n = hub.log.length;
    for (let k = 0; k < 4; k++) await new Promise((r) => setTimeout(r, 0));
    for (const c of clients) c.timers.runDue();
    for (let k = 0; k < 2; k++) await new Promise((r) => setTimeout(r, 0));
    if (hub.log.length === n) return;
  }
}

export type Policy = (lg: Legal, me: string) => Action;
export const passive: Policy = (lg) => (lg.check ? { a: "check" } : { a: "call" });

/** play until the running hand has ended (every client acts with the policy) */
export async function playHand(hub: Hub, cs: Client[], policy: Policy = passive, maxSteps = 400) {
  const start = cs[0]!.store.table.verdicts.length;
  for (let i = 0; i < maxSteps; i++) {
    await settle(hub, cs);
    const t = cs[0]!.store.table;
    if (!t.hand && t.verdicts.length > start) return;
    let acted = false;
    for (const c of cs) {
      const d = duty(c.store.table, c.room.me);
      if (d?.step === "act") { await c.proto.act(policy(d.legal, c.room.me)); acted = true; }
    }
    if (!acted && !t.hand) return;
  }
  throw new Error("hand did not end");
}

export const tableHash = (c: Client) => stateHash({ ...c.store.table, cursor: null });
