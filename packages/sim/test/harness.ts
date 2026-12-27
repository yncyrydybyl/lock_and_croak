/** A fake room for table tests: events with ids and server timestamps, glass frogs, autoplay. */
import {
  type Action,
  type Evil,
  type FoldOptions,
  type FrogClient,
  type Legal,
  type RoomEvent,
  type Table,
  EV,
  GlassFrog,
  GlassProtocol,
  actEvent,
  claimEvent,
  duty,
  foldTable,
  handEvent,
  perform,
  seatEvent,
} from "../src";

export const ROOM = "!pond:example.org";
export const opts: FoldOptions = { room: ROOM, protocol: new GlassProtocol() };
export const mx = (name: string) => `@${name}:example.org`;

export type Policy = (t: Table, me: string, lg: Legal) => Action;
export const passive: Policy = (_t, _me, lg) => (lg.check ? { a: "check" } : { a: "call" });

export class FakeRoom {
  events: RoomEvent[] = [];
  ts = 1_700_000_000_000;
  private n = 0;
  frogs = new Map<string, FrogClient>();
  constructor(
    readonly o: FoldOptions = opts,
    readonly make: (mxid: string, secret: string, evil: Evil) => FrogClient = (m, s, e) => new GlassFrog(m, s, e),
  ) {}

  frog(name: string, evil: Evil = "none"): string {
    const m = mx(name);
    this.frogs.set(m, this.make(m, "secret-" + name, evil));
    return m;
  }
  post(sender: string, type: string, content: unknown, dt = 1000): string {
    this.ts += dt;
    const id = `$ev${String(++this.n).padStart(5, "0")}`;
    this.events.push({ type, sender, content, event_id: id, ts: this.ts });
    return id;
  }
  private cached: { n: number; t: Table } | null = null;
  /** incremental: events are appended in chain order, so the new ones continue the last fold */
  table(): Table {
    if (this.cached && this.cached.n === this.events.length) return this.cached.t;
    const t = this.cached ? foldTable(this.events.slice(this.cached.n), this.o, this.cached.t) : foldTable(this.events, this.o);
    this.cached = { n: this.events.length, t };
    return t;
  }
  sit(m: string, pad: number) {
    const e = seatEvent("sit", pad);
    return this.post(m, e.type, e.content);
  }
  seat(m: string, act: "leave" | "out" | "back" | "refill") {
    const e = seatEvent(act);
    return this.post(m, e.type, e.content);
  }
  start(by: string): string {
    const e = handEvent(this.table(), by, this.ts + 1000);
    if (!e) throw new Error("no hand can start");
    return this.post(by, e.type, e.content);
  }
  /** one automatic step by whoever owes one; returns false when nobody owes anything */
  stepOnce(policy: Policy = passive, skip: (m: string, step: string) => boolean = () => false): boolean {
    const t = this.table();
    if (!t.hand) return false;
    for (const m of t.hand.seats) {
      const d = duty(t, m);
      if (!d || skip(m, d.step)) continue;
      if (d.step === "act") {
        const e = actEvent(t, policy(t, m, d.legal));
        this.post(m, e.type, e.content);
      } else {
        const e = perform(t, this.o.room, d, this.frogs.get(m)!, this.o.protocol);
        this.post(m, e.type, e.content);
      }
      return true;
    }
    return false;
  }
  /** play until the hand ends (or nobody can move) */
  run(policy: Policy = passive, skip?: (m: string, step: string) => boolean, max = 500): Table {
    for (let i = 0; i < max && this.stepOnce(policy, skip); i++);
    return this.table();
  }
  claim(by: string, wait: number): string | null {
    this.ts += wait;
    const e = claimEvent(this.table(), by, this.ts + 1);
    if (!e) return null;
    return this.post(by, e.type, e.content, 1);
  }
}

/** Fisher-Yates with a tiny LCG (test-only arrival orders) */
export function scramble<T>(a: readonly T[], seed: number): T[] {
  const out = a.slice();
  let s = seed >>> 0;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export { EV };
