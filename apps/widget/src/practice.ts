/**
 * Practice ponds (GAME.md §3.4): the same Store, fold and Proto as room play, on a MemoryRoom with
 * frog bots whose keys live on this device. Nothing is sent to the room. Timers are off: bots answer
 * at once (paced only for the jar dance), there are no claims.
 *
 * A session is POND_HANDS hands or until one side is bust. Stars per §5; the best stars per pond
 * are kept per device (`lockcroak.practice`) and reported as io.marcade.progress.
 */
import {
  BOT_NAMES, POND_BOTS, START_STACK, type Bot, type Practice,
  botMove, createRng, handEvent, newPractice, parsePractice, pondOver, pondStars, recordPond, seatEvent,
} from "@lockcroak/sim";
import { type Jar } from "./jar";
import { MemoryRoom } from "./net/room";
import { Proto } from "./proto";
import { Store, type Timers } from "./state";

export const PRACTICE_KEY = "lockcroak.practice";

export function loadPractice(ls: Pick<Storage, "getItem"> | null = typeof localStorage !== "undefined" ? localStorage : null): Practice {
  try { return parsePractice(JSON.parse(ls?.getItem(PRACTICE_KEY) ?? "null")) ?? newPractice(); } catch { return newPractice(); }
}
export function savePractice(p: Practice, ls: Pick<Storage, "setItem"> | null = typeof localStorage !== "undefined" ? localStorage : null) {
  try { ls?.setItem(PRACTICE_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

export interface PondResult { pond: number; stars: number; start: number; end: number; hands: number; bust: boolean }

export interface PracticeOptions {
  pond: number;
  seed: number;
  jar: Jar;
  myName: string;
  /** ms between bot steps (protocol / betting) */
  pace?: { step: number; act: number; next: number };
  timers?: Timers;
  onEnd?: (r: PondResult) => void;
}

export const BOT_ID = (i: number) => `@${BOT_NAMES[i]!.toLowerCase()}:pond.local`;

export class PracticeGame {
  readonly room: MemoryRoom;
  readonly store: Store;
  readonly proto: Proto;
  readonly bots: Bot[];
  readonly pond: number;
  private timers: Timers;
  private pending: unknown = null;
  private over = false;
  private off: () => void;
  result: PondResult | null = null;

  constructor(private o: PracticeOptions) {
    this.pond = o.pond;
    this.timers = o.timers ?? { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
    this.room = new MemoryRoom("@you:pond.local", o.myName, `practice-${o.pond}-${o.seed}`);
    const tiers = POND_BOTS[o.pond - 1] ?? POND_BOTS[0]!;
    this.bots = tiers.map((tier, i) => {
      const mxid = BOT_ID(i);
      this.room.names.set(mxid, BOT_NAMES[i]!);
      return { mxid, tier, client: o.jar.client(mxid, `bot-${o.seed}-${i}`), rng: createRng(o.seed * 101 + i * 7 + 1) };
    });
    this.store = new Store(this.room, { jar: o.jar, practice: true, now: () => this.room.ts, timers: this.timers, storage: null });
    let n = 0;
    this.proto = new Proto(this.store, o.jar, { claims: false, session: null, secret: () => `you-${o.seed}-${n++}`, timers: this.timers });
    this.off = this.store.on((why) => { if (why === "table") this.schedule(); });
  }

  async start() {
    await this.store.load();
    this.room.post(this.room.me, seatEvent("sit", 0).type, seatEvent("sit", 0).content);
    this.bots.forEach((b, i) => { const e = seatEvent("sit", i + 1); this.room.post(b.mxid, e.type, e.content); });
  }

  /** hands finished this session */
  hands() { return this.store.table.verdicts.filter((v) => v.kind === "ok").length; }

  private schedule() {
    if (this.pending || this.over) return;
    const t = this.store.table;
    const pace = this.o.pace ?? { step: 260, act: 750, next: 1600 };
    if (!t.hand) {
      const me = t.stacks[this.room.me] ?? START_STACK;
      const bots = this.bots.map((b) => t.stacks[b.mxid] ?? START_STACK);
      if (t.pads.filter(Boolean).length === this.bots.length + 1 && pondOver(this.hands(), me, bots)) return this.finish(me, bots);
      if (t.pads.filter(Boolean).length < this.bots.length + 1) return;
      this.pending = this.timers.set(() => {
        this.pending = null;
        const e = handEvent(this.store.table, this.room.me, this.room.ts + 1000);
        if (e) this.room.post(this.room.me, e.type, e.content);
      }, pace.next);
      return;
    }
    const m = botMove(t, this.room.roomId, this.bots, this.o.jar.protocol);
    if (!m) return;
    this.pending = this.timers.set(() => {
      this.pending = null;
      // the table may have moved on: recompute
      const m2 = botMove(this.store.table, this.room.roomId, this.bots, this.o.jar.protocol);
      if (m2) this.room.post(m2.sender, m2.type, m2.content);
    }, m.type.endsWith(".act") ? pace.act : pace.step);
  }

  private finish(me: number, bots: number[]) {
    this.over = true;
    const bust = bots.every((b) => b <= 0);
    const stars = pondStars(START_STACK, me, bust);
    this.result = { pond: this.pond, stars, start: START_STACK, end: me, hands: this.hands(), bust };
    this.o.onEnd?.(this.result);
  }

  stop() {
    this.over = true;
    if (this.pending) this.timers.clear(this.pending);
    this.off();
    this.proto.stop();
    this.store.dispose();
  }
}

/** record a finished pond session; returns the new practice record */
export function recordResult(p: Practice, r: PondResult, ts: number): Practice {
  return recordPond(p, r.pond, r.stars, ts);
}
