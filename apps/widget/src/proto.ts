/**
 * Drives the client side of the protocol for my frog: posts my key, shakes the jar, turns my key
 * for every street (shares), reveals at the end, and posts claims when another frog's wait is
 * over. Betting is the player's choice (ui), everything else is automatic.
 *
 * - "What do I owe now" comes from packages/sim driver.duty(), the event from driver.perform().
 * - Each duty is sent once per (hand, step, street); a failed send is retried after 3 s.
 * - Per-hand secrets live in sessionStorage (`lockcroak.secret.<me>|<room>|<hand>`), so a reload
 *   mid-hand continues with the same key and seed. Closing the app mid-hand leads to the
 *   void-and-forfeit rule after a claim.
 * - Claims: when the wait's deadline (server time) is over, post a claim after a random 0-5 s
 *   jitter, once per wait; again after 10 s if the table did not move (my clock may be early).
 *   Not while my own view has a hole (a `prev` I never saw): first a hello, then up to 12 s for the digest.
 *   Right before posting, the latest chain events are read back from the host: a dropped last event
 *   leaves no hole to see, and the frog I would claim against may already have answered.
 */
import {
  type Action, type Card, type Evil, type FrogClient, type Table, type Wait,
  actEvent, claimEvent, duty, handEvent, myHole, perform, seatEvent, wait,
} from "@lockcroak/sim";
import { freshSecret, type Jar } from "./jar";
import type { Store, Timers } from "./state";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export interface ProtoOptions {
  /** claims on (room play); off in practice (timers off) */
  claims?: boolean;
  /** dev-only cheating client (`?dev=evil-shuffle`) */
  evil?: Evil;
  rand?: () => number;
  secret?: () => string;
  session?: StorageLike | null;
  timers?: Timers;
  /** how often the claim check runs */
  tickMs?: number;
}

const SECRET_PREFIX = "lockcroak.secret.";
/** how long a gap holds my claims back while the digest is on its way */
const GAP_WAIT_MS = 12_000;

export class Proto {
  private sent = new Map<string, number>();
  private claimTimer: unknown = null;
  private claimKey = "";
  /** claim keys whose catch-up read the host refused once */
  private readFailed = new Set<string>();
  private claimedAt = new Map<string, number>();
  /** when a gap in a hand made me ask for a digest (once per hand: a gap nobody fills is no reason to wait forever) */
  private gapAsked = new Map<string, number>();
  private clients = new Map<string, FrogClient>();
  private tick: unknown = null;
  private holeCache: { hand: string; cards: Card[] } | null = null;
  private rand: () => number;
  private session: StorageLike | null;
  private timers: Timers;
  private stopped = false;
  private off: () => void;
  /** the next hand start is on its way (between tapping and the echo) */
  starting = false;

  constructor(private store: Store, private jar: Jar, private o: ProtoOptions = {}) {
    this.rand = o.rand ?? Math.random;
    this.session = o.session === undefined ? (typeof sessionStorage !== "undefined" ? sessionStorage : null) : o.session;
    this.timers = o.timers ?? { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
    this.off = store.on((why) => { if (why === "table" || why === "load") this.step(); });
    if (o.claims !== false) {
      const loop = () => { if (this.stopped) return; this.checkClaim(); this.tick = this.timers.set(loop, o.tickMs ?? 1000); };
      this.tick = this.timers.set(loop, o.tickMs ?? 1000);
    }
  }

  stop() {
    this.stopped = true;
    this.off();
    if (this.tick) this.timers.clear(this.tick);
    if (this.claimTimer) this.timers.clear(this.claimTimer);
  }

  private get me() { return this.store.me; }
  private get t(): Table { return this.store.table; }

  // ------------------------------------------------------------ secrets

  private secretFor(hand: string): string {
    const k = `${SECRET_PREFIX}${this.me}|${this.store.opts.room}|${hand}`;
    let s: string | null = null;
    try { s = this.session?.getItem(k) ?? null; } catch { s = null; }
    if (!s) {
      s = this.o.secret ? this.o.secret() : freshSecret();
      try {
        this.session?.setItem(k, s);
        this.prune(k);
      } catch { /* memory only */ }
    }
    return s;
  }

  /** keep only the last few hands' secrets */
  private prune(keep: string) {
    const s = this.session;
    if (!s) return;
    const mine: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.startsWith(`${SECRET_PREFIX}${this.me}|`) && k !== keep) mine.push(k);
    }
    for (const k of mine.slice(0, Math.max(0, mine.length - 3))) s.removeItem(k);
  }

  client(hand: string): FrogClient {
    let c = this.clients.get(hand);
    if (!c) {
      c = this.jar.client(this.me, this.secretFor(hand), this.o.evil ?? "none");
      this.clients.set(hand, c);
      if (this.clients.size > 4) this.clients.delete(this.clients.keys().next().value as string);
    }
    return c;
  }

  // ------------------------------------------------------------ automatic duties

  /** run after every fold: post what I owe, if it is automatic */
  step() {
    if (this.stopped) return;
    const t = this.t;
    if (!t.hand) { this.starting = false; return; }
    this.starting = false;
    const d = duty(t, this.me);
    if (!d || d.step === "act") return;
    const key = `${t.hand.id}|${d.step}|${d.step === "share" ? d.street : ""}`;
    const at = this.sent.get(key);
    if (at !== undefined) return;
    this.sent.set(key, this.store.now());
    if (this.sent.size > 200) this.sent.delete(this.sent.keys().next().value as string);
    let out;
    try {
      out = perform(t, this.store.opts.room, d, this.client(t.hand.id), this.jar.protocol);
    } catch (e) {
      console.error("[lockcroak] duty failed", e);
      return;
    }
    void this.store.post(out.type, out.content).then((id) => {
      if (id) return;
      // failed: allow a retry
      this.timers.set(() => { this.sent.delete(key); this.step(); }, 3000);
    });
  }

  /** my own hole cards for the running hand (null until every other frog turned its key) */
  hole(): Card[] | null {
    const h = this.t.hand;
    if (!h || !h.seats.includes(this.me)) return null;
    if (this.holeCache?.hand === h.id) return this.holeCache.cards;
    const cs = myHole(this.t, this.store.opts.room, this.me, this.client(h.id));
    if (cs) this.holeCache = { hand: h.id, cards: cs };
    return cs;
  }

  // ------------------------------------------------------------ player actions

  async act(a: Action): Promise<boolean> {
    const t = this.t;
    const d = duty(t, this.me);
    if (!d || d.step !== "act") return false;
    const key = `${t.hand!.id}|act|${t.hand!.bet.seq}`;
    if (this.sent.has(key)) return false;
    this.sent.set(key, this.store.now());
    const e = actEvent(t, a);
    const id = await this.store.post(e.type, e.content);
    if (!id) this.sent.delete(key);
    return !!id;
  }

  async startHand(): Promise<boolean> {
    if (this.starting) return false;
    const e = handEvent(this.t, this.me, this.store.now());
    if (!e) return false;
    this.starting = true;
    const id = await this.store.post(e.type, e.content);
    if (!id) this.starting = false;
    else this.timers.set(() => { this.starting = false; }, 8000);
    return !!id;
  }

  async seat(act: "sit" | "leave" | "out" | "back" | "refill", pad?: number): Promise<boolean> {
    const e = seatEvent(act, pad);
    return !!(await this.store.post(e.type, e.content));
  }

  // ------------------------------------------------------------ claims

  currentWait(): Wait | null { return wait(this.t); }

  /** called every second: schedule a claim once the wait is over */
  checkClaim() {
    const t = this.t;
    const h = t.hand;
    const w = wait(t);
    if (!h || !w || w.who.length === 0) return this.cancelClaim();
    // I am one of the missing: my own duty is on its way, the others claim
    if (w.who.includes(this.me)) return this.cancelClaim();
    // my chain has a hole (a reload or a late join read back an incomplete history): ask the
    // others for a digest first; a claim from a stale view would split the table for good
    if (this.store.handGap()) {
      const asked = this.gapAsked.get(h.id);
      if (asked === undefined) {
        this.gapAsked.set(h.id, this.store.now());
        if (this.gapAsked.size > 20) this.gapAsked.delete(this.gapAsked.keys().next().value as string);
        this.store.hello();
      }
      if (asked === undefined || this.store.now() - asked < GAP_WAIT_MS) return this.cancelClaim();
    }
    if (this.store.now() <= w.deadline) return this.cancelClaim();
    const key = `${h.id}|${h.lastId}|${w.step}`;
    const last = this.claimedAt.get(key);
    if (last !== undefined && this.store.now() - last < 10_000) return;
    if (this.claimTimer && this.claimKey === key) return;
    this.cancelClaim();
    this.claimKey = key;
    this.claimTimer = this.timers.set(() => {
      this.claimTimer = null;
      void this.claim(key);
    }, Math.floor(this.rand() * 5000));
  }

  /**
   * Post the claim for `key`, but only after re-reading the room's latest chain events: my host may
   * have dropped the event that ended this wait (the last one of the chain, so no later event shows
   * the hole). If the table moved, or the read opened a hole, there is nothing to claim (yet).
   */
  private async claim(key: string) {
    const still = () => { const t2 = this.t; return !!t2.hand && `${t2.hand.id}|${t2.hand.lastId}|${wait(t2)?.step}` === key; };
    if (this.stopped || !still()) return;
    // held for 10 s whatever happens next (no second read or claim right behind this one)
    this.claimedAt.set(key, this.store.now());
    const ok = await this.store.catchUp();
    if (this.stopped || !still() || this.store.handGap()) return;
    if (!ok && !this.readFailed.has(key)) {
      // the host would not tell: ask the others first, claim on the next round if still stuck
      this.readFailed.add(key);
      if (this.readFailed.size > 20) this.readFailed.delete(this.readFailed.values().next().value as string);
      this.store.hello();
      return;
    }
    const t2 = this.t;
    const w = wait(t2);
    if (!w || w.who.includes(this.me) || this.store.now() <= w.deadline) return;
    const e = claimEvent(t2, this.me, this.store.now());
    if (!e) return;
    this.claimedAt.set(key, this.store.now());
    void this.store.post(e.type, e.content);
  }

  private cancelClaim() {
    if (this.claimTimer) this.timers.clear(this.claimTimer);
    this.claimTimer = null;
    this.claimKey = "";
  }
}
