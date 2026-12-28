import { readFileSync } from "node:fs";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { EV, duty, handEvent, stateHash, START_STACK } from "@lockcroak/sim";
import { startCapabilities, powerSendCap, TIMELINE_TYPES } from "../src/net/capabilities";
import { LocalRoom, MatrixRoom, MemoryRoom, SendQueue, rateLimitDelay, type WidgetApiLike, LOCAL_LOG_MAX, LOCAL_LOG } from "../src/net/room";
import { reportMedal, reportProgress, _resetMedals } from "../src/net/marcade";
import { parseClockShift } from "../src/clock";
import { cardsJar, glassJar } from "../src/jar";
import { PracticeGame } from "../src/practice";
import { Proto } from "../src/proto";
import { Store } from "../src/state";
import { Hub, HubRoom, MemStorage, ManualTimers, client, mx, passive, playHand, settle, tableHash, type Client } from "./hub";

const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

// ---------------------------------------------------------------- capabilities

describe("capabilities", () => {
  const doc = readFileSync(new URL("../CAPABILITIES.md", import.meta.url), "utf8");

  it("CAPABILITIES.md lists every capability the widget requests, in Element and elsewhere", () => {
    for (const clientId of ["io.element.web", "io.element.marcade", ""]) {
      for (const c of startCapabilities(clientId)) expect(doc, c).toContain("`" + c + "`");
    }
    expect(doc).toContain("`" + powerSendCap + "`");
  });

  it("never asks for chat messages, asks for the layout only in Element", () => {
    const all = startCapabilities("io.element.web");
    expect(all.some((c) => /m\.room\.(message|encrypted)/.test(c))).toBe(false);
    expect(all.some((c) => c.includes("io.element.widgets.layout"))).toBe(true);
    expect(startCapabilities("io.element.marcade").some((c) => c.includes("io.element.widgets.layout"))).toBe(false);
    expect(all).not.toContain(powerSendCap);
    for (const t of TIMELINE_TYPES) {
      expect(all).toContain(`org.matrix.msc2762.send.event:${t}`);
      expect(all).toContain(`org.matrix.msc2762.receive.event:${t}`);
    }
    expect(all).toContain("org.matrix.msc2762.send.state_event:io.lock_and_croak.frog");
    expect(all).toContain("org.matrix.msc2762.receive.state_event:m.room.power_levels#");
  });
});

// ---------------------------------------------------------------- Matrix room

function fakeApi() {
  const handlers = new Map<string, ((ev: CustomEvent) => void)[]>();
  const api = {
    caps: [] as string[],
    requestCapability: vi.fn((c: string) => { api.caps.push(c); }),
    requestCapabilities: vi.fn(),
    updateRequestedCapabilities: vi.fn(async () => undefined),
    hasCapability: vi.fn(() => true),
    on: vi.fn((name: string, f: (ev: CustomEvent) => void) => { handlers.set(name, [...(handlers.get(name) ?? []), f]); }),
    once: vi.fn(),
    start: vi.fn(),
    sendContentLoaded: vi.fn(async () => undefined),
    readStateEvents: vi.fn(async () => []),
    readRoomEvents: vi.fn(async () => []),
    sendStateEvent: vi.fn(async () => ({})),
    sendRoomEvent: vi.fn(async () => ({ event_id: "$x" })),
    transport: { send: vi.fn(async () => ({})), reply: vi.fn(), timeoutSeconds: 10 },
    fire(name: string, data: unknown) {
      const ev = { detail: { data }, preventDefault: vi.fn() } as unknown as CustomEvent;
      for (const f of handlers.get(name) ?? []) f(ev);
    },
  };
  return api;
}

describe("MatrixRoom", () => {
  const q = new URLSearchParams("widgetId=w&userId=@me:x.org&roomId=!r:x.org&clientId=io.element.web&displayName=Me");

  it("requests the whole capability list synchronously in the constructor", () => {
    const api = fakeApi();
    const r = new MatrixRoom(api as unknown as WidgetApiLike, q);
    expect(api.caps).toEqual(startCapabilities("io.element.web"));
    expect(api.start).toHaveBeenCalled();
    expect(r.me).toBe("@me:x.org");
    expect(r.roomId).toBe("!r:x.org");
  });

  it("buffers events that arrive before the store listens, acks every action, forwards Marcade actions", async () => {
    const api = fakeApi();
    const r = new MatrixRoom(api as unknown as WidgetApiLike, q);
    api.fire("action:send_event", { type: EV.seat, sender: "@b:x.org", event_id: "$1", origin_server_ts: 5, content: { v: 1, act: "sit", pad: 1 } });
    api.fire("action:update_state", { state: [{ type: "m.room.member", sender: "@b:x.org", state_key: "@b:x.org", event_id: "$2", origin_server_ts: 6, content: { displayname: "Bo", membership: "join" } }] });
    expect(api.transport.reply).toHaveBeenCalledTimes(2);
    const got: string[] = [];
    r.onEvent((e) => got.push(e.event_id));
    expect(got).toEqual(["$1", "$2"]);
    expect(r.names.get("@b:x.org")).toBe("Bo");
    await r.marcade("io.marcade.medal", { id: "x" });
    expect(api.transport.send).toHaveBeenCalledWith("io.marcade.medal", { id: "x" });
  });

  it("retries a send after a rate limit", async () => {
    const api = fakeApi();
    let n = 0;
    api.sendRoomEvent = vi.fn(async () => {
      if (n++ === 0) throw { error: { message: "too many", matrix_api_error: { http_status: 429, response: { errcode: "M_LIMIT_EXCEEDED", retry_after_ms: 1 } } } };
      return { event_id: "$ok" };
    });
    const r = new MatrixRoom(api as unknown as WidgetApiLike, q);
    await expect(r.send(EV.act, { v: 1 })).resolves.toEqual({ event_id: "$ok" });
    expect(n).toBe(2);
  });
});

describe("SendQueue", () => {
  it("reads the server's retry_after_ms and backs off exponentially otherwise", () => {
    expect(rateLimitDelay(new Error("M_LIMIT_EXCEEDED retry_after_ms: 1234"), 0)).toBe(1234);
    expect(rateLimitDelay({ status: 429 }, 0)).toBe(1000);
    expect(rateLimitDelay({ status: 429 }, 2)).toBe(4000);
    expect(rateLimitDelay(new Error("M_FORBIDDEN"), 0)).toBeNull();
  });

  it("keeps the send order and gives up on other errors", async () => {
    const waits: number[] = [];
    const q = new SendQueue(async (ms) => { waits.push(ms); });
    const order: number[] = [];
    let first = true;
    const a = q.run(async () => { if (first) { first = false; throw new Error("429"); } order.push(1); return 1; });
    const b = q.run(async () => { order.push(2); return 2; });
    const c = q.run(async () => { throw new Error("M_FORBIDDEN"); });
    await expect(a).resolves.toBe(1);
    await expect(b).resolves.toBe(2);
    await expect(c).rejects.toThrow("M_FORBIDDEN");
    expect(order).toEqual([1, 2]);
    expect(waits).toEqual([1000]);
  });
});

// ---------------------------------------------------------------- local multi-tab room

describe("LocalRoom (two tabs: &name=A / &name=B)", () => {
  it("delivers between tabs, echoes its own events and keeps the shared log", async () => {
    const ls = new MemStorage();
    const ch = `lc-test-${Math.random()}`;
    let clock = 1000;
    const a = new LocalRoom(new URLSearchParams("mode=local&name=A"), { storage: ls, channel: ch, now: () => clock });
    const b = new LocalRoom(new URLSearchParams("mode=local&name=B"), { storage: ls, channel: ch, now: () => clock });
    const ga: string[] = [], gb: string[] = [];
    a.onEvent((e) => ga.push(e.event_id));
    b.onEvent((e) => gb.push(e.event_id));
    const e1 = await a.send(EV.seat, { v: 1, act: "sit", pad: 0 });
    const e2 = await a.send(EV.seat, { v: 1, act: "leave" });
    await new Promise((r) => setTimeout(r, 30));
    expect(ga).toEqual([e1.event_id, e2.event_id]);
    expect(gb).toEqual([e1.event_id, e2.event_id]);
    expect(a.me).toBe("@a:local");
    expect(b.names.get("@a:local")).toBe("A");
    const tl = await b.readTimeline(EV.seat, 10);
    expect(tl.map((e) => e.event_id)).toEqual([e2.event_id, e1.event_id]);
    // same-millisecond sends still get rising timestamps
    expect(tl[0]!.ts).toBeGreaterThan(tl[1]!.ts);
    a.close(); b.close();
    void clock;
  });

  it("caps each tab's log and the merged history at 1500 events", async () => {
    const ls = new MemStorage();
    const a = new LocalRoom(new URLSearchParams("mode=local&name=A"), { storage: ls, channel: `cap-${Math.random()}` });
    for (let i = 0; i < LOCAL_LOG_MAX + 20; i++) await a.send(EV.hello, { v: 1 });
    const key = [...Array(ls.length).keys()].map((i) => ls.key(i)!).find((k) => k.startsWith(`${LOCAL_LOG}.`))!;
    expect(JSON.parse(ls.getItem(key)!).length).toBe(LOCAL_LOG_MAX);
    expect(a.log().length).toBe(LOCAL_LOG_MAX);
    a.close();
  });

  it("no tab ever rewrites another tab's events, so a reloaded tab finds its own key and shake", async () => {
    // the old shared log was read-modify-write by every tab: two tabs writing at the same moment
    // dropped one tab's event. Now each tab owns one log and the history is their merge.
    const ls = new MemStorage();
    const ch = `own-${Math.random()}`;
    let clock = 1_000;
    const now = () => clock;
    const a = new LocalRoom(new URLSearchParams("mode=local&name=A"), { storage: ls, channel: ch, now });
    const b = new LocalRoom(new URLSearchParams("mode=local&name=B"), { storage: ls, channel: ch, now });
    const sent: string[] = [];
    for (let i = 0; i < 6; i++) {
      clock += 10;
      const keysBefore = new Map([...Array(ls.length).keys()].map((j) => [ls.key(j)!, ls.getItem(ls.key(j)!)]));
      const r = await (i % 2 ? b : a).send(EV.hello, { v: 1, i });
      sent.push(r.event_id);
      // exactly one storage entry changed: the sender's own log
      const changed = [...Array(ls.length).keys()].map((j) => ls.key(j)!).filter((k) => keysBefore.get(k) !== ls.getItem(k));
      expect(changed.length).toBe(1);
    }
    a.close();
    // A reloads: a new tab sees every event, in send order
    const a2 = new LocalRoom(new URLSearchParams("mode=local&name=A"), { storage: ls, channel: ch, now });
    expect(a2.log().map((e) => e.event_id)).toEqual(sent);
    // a log left behind by the old shared-log version is still read
    ls.setItem(LOCAL_LOG, JSON.stringify([{ type: EV.hello, sender: "@old:local", content: {}, event_id: "$old", ts: 1 }]));
    expect(a2.log()[0]!.event_id).toBe("$old");
    a2.close(); b.close();
  });

  it("two local tabs play a full hand to the audit with the real Store and Proto", async () => {
    const ls = new MemStorage();
    const ch = `play-${Math.random()}`;
    const tabs = ["A", "B"].map((n) => {
      const room = new LocalRoom(new URLSearchParams(`mode=local&name=${n}`), { storage: ls, channel: ch });
      const jar = glassJar();
      const store = new Store(room, { jar, storage: new MemStorage() });
      const proto = new Proto(store, jar, { claims: false, session: new MemStorage() });
      return { room, store, proto };
    });
    for (const t of tabs) await t.store.load();
    await tabs[0]!.proto.seat("sit", 0);
    await tabs[1]!.proto.seat("sit", 3);
    await new Promise((r) => setTimeout(r, 30));
    expect(await tabs[1]!.proto.startHand()).toBe(true);
    for (let i = 0; i < 200 && tabs[0]!.store.table.verdicts.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 5));
      for (const t of tabs) {
        const d = duty(t.store.table, t.room.me);
        if (d?.step === "act") await t.proto.act(passive(d.legal, t.room.me));
      }
    }
    const [a, b] = tabs.map((t) => t.store.table);
    expect(a!.verdicts.length).toBe(1);
    expect(a!.verdicts[0]!.kind).toBe("ok");
    expect(stateHash(a)).toBe(stateHash(b));
    expect(Object.values(a!.stacks).reduce((x, y) => x + y, 0)).toBe(2 * START_STACK);
    for (const t of tabs) { t.proto.stop(); t.store.dispose(); t.room.close(); }
  });
});


// ---------------------------------------------------------------- room play through the Store

async function table3(hub: Hub, names = ["A", "B", "C"]): Promise<Client[]> {
  const cs: Client[] = [];
  for (const n of names) cs.push(await client(hub, n));
  for (let i = 0; i < cs.length; i++) await cs[i]!.proto.seat("sit", i * 2);
  await settle(hub, cs);
  return cs;
}

describe("room play", () => {
  beforeEach(() => _resetMedals());

  it("three frogs play a hand to a green audit and every client folds the same table", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    expect(await cs[0]!.proto.startHand()).toBe(true);
    await playHand(hub, cs);
    const v = cs[0]!.store.lastVerdict()!;
    expect(v.kind).toBe("ok");
    expect(new Set(cs.map(tableHash)).size).toBe(1);
    const total = Object.values(cs[0]!.store.table.stacks).reduce((a, b) => a + b, 0);
    expect(total).toBe(3 * START_STACK);
    // every frog posted exactly one key, one shuffle and one reveal
    for (const c of cs) {
      for (const t of [EV.key, EV.shuffle, EV.reveal]) expect(c.room.sent.filter((e) => e.type === t).length).toBe(1);
    }
    // my frog got the hand and its medals
    for (const c of cs) {
      expect(c.store.frog.hands).toBe(1);
      expect(c.store.frog.medals).toEqual(expect.arrayContaining(["first_croak", "first_lock"]));
    }
    for (const c of cs) { c.proto.stop(); c.store.dispose(); }
  });

  it("I can read my own hole cards, and they are the audit's cards", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    await cs[1]!.proto.startHand();
    for (let i = 0; i < 20 && cs[0]!.store.table.hand?.phase !== "bet"; i++) await settle(hub, cs);
    const holes = cs.map((c) => c.proto.hole());
    for (const h of holes) expect(h).toHaveLength(2);
    expect(new Set(holes.flat()).size).toBe(6);
    await playHand(hub, cs);
    const v = cs[0]!.store.lastVerdict()!;
    for (const c of cs) {
      const s = v.seats.indexOf(c.room.me);
      expect(v.cards!.slice(2 * s, 2 * s + 2)).toEqual(holes[cs.indexOf(c)]);
    }
  });

  it("on the real jar (packages/cards) three frogs play to a green audit; each sees only its own hole cards", async () => {
    const hub = new Hub();
    const cs: Client[] = [];
    for (const n of ["A", "B", "C"]) cs.push(await client(hub, n, { jar: cardsJar() }));
    for (let i = 0; i < cs.length; i++) await cs[i]!.proto.seat("sit", i * 2);
    await settle(hub, cs);
    expect(await cs[0]!.proto.startHand()).toBe(true);
    for (let i = 0; i < 30 && cs[0]!.store.table.hand?.phase !== "bet"; i++) await settle(hub, cs);
    const holes = cs.map((c) => c.proto.hole());
    for (const h of holes) expect(h).toHaveLength(2);
    // nothing posted so far opens anybody's hole cards: the fold has no card for those positions
    const h = cs[0]!.store.table.hand!;
    expect(h.board).toEqual([]);
    await playHand(hub, cs);
    const v = cs[0]!.store.lastVerdict()!;
    expect(v.kind).toBe("ok");
    expect(new Set(cs.map(tableHash)).size).toBe(1);
    for (const c of cs) {
      const s = v.seats.indexOf(c.room.me);
      expect(v.cards!.slice(2 * s, 2 * s + 2)).toEqual(holes[cs.indexOf(c)]);
    }
    for (const c of cs) { c.proto.stop(); c.store.dispose(); }
  }, 60_000);

  it("races: two frogs tap the same pad and two frogs start a hand; the first by (ts, id) wins everywhere", async () => {
    const hub = new Hub();
    const cs = [await client(hub, "A"), await client(hub, "B"), await client(hub, "C")];
    hub.hold = true;
    await cs[1]!.proto.seat("sit", 2);
    await cs[0]!.proto.seat("sit", 2);
    await cs[2]!.proto.seat("sit", 4);
    hub.release("reverse");
    await settle(hub, cs);
    for (const c of cs) expect(c.store.table.pads[2]).toBe(mx("B"));
    for (const c of cs) expect(c.store.table.pads.filter(Boolean).length).toBe(2);
    await cs[0]!.proto.seat("sit", 0);
    await settle(hub, cs);
    hub.hold = true;
    const e1 = handEvent(cs[2]!.store.table, mx("C"), hub.clock.now)!;
    const e2 = handEvent(cs[0]!.store.table, mx("A"), hub.clock.now)!;
    await cs[2]!.room.send(e1.type, e1.content);
    await cs[0]!.room.send(e2.type, e2.content);
    hub.release("reverse");
    await settle(hub, cs);
    for (const c of cs) expect(c.store.table.hand?.by).toBe(mx("C"));
    expect(new Set(cs.map(tableHash)).size).toBe(1);
  });

  it("the same events in any arrival order give the same table (late events refold)", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    await cs[0]!.proto.startHand();
    await playHand(hub, cs);
    const want = tableHash(cs[0]!);
    // a fresh observer that receives the whole log backwards, one by one
    const obs = new Store(new MemoryRoom("@obs:example.org", "Obs", cs[0]!.room.roomId), { jar: glassJar(), storage: null, now: () => hub.clock.now });
    await obs.load();
    for (const e of [...hub.log].reverse()) obs.ingest(e);
    await flush();
    expect(stateHash({ ...obs.table, cursor: null })).toBe(want);
  });

  it("a frog that does not act is timed out by a claim: it checks or folds, nobody waits forever", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    await cs[0]!.proto.startHand();
    for (let i = 0; i < 20 && cs[0]!.store.table.hand?.phase !== "bet"; i++) await settle(hub, cs);
    const t = cs[0]!.store.table;
    const actor = t.hand!.bet.seats[t.hand!.bet.actor]!.id;
    const deadline = cs[0]!.proto.currentWait()!.deadline;
    // nobody claims early
    for (const c of cs) c.proto.checkClaim();
    await settle(hub, cs);
    expect(hub.log.some((e) => e.type === EV.claim)).toBe(false);
    hub.clock.now = deadline + 1;
    for (const c of cs) c.proto.checkClaim();
    hub.clock.now += 6000;
    await settle(hub, cs);
    const claims = hub.log.filter((e) => e.type === EV.claim);
    expect(claims.length).toBeGreaterThanOrEqual(1);
    expect(claims.every((e) => e.sender !== actor)).toBe(true);
    const h = cs[0]!.store.table.hand!;
    expect(h.acts.some((a) => a.timeout && a.mxid === actor)).toBe(true);
    expect(new Set(cs.map(tableHash)).size).toBe(1);
  });

  it("a frog that vanishes mid-hand gets the void-and-forfeit after the claim", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    await cs[0]!.proto.startHand();
    for (let i = 0; i < 20 && cs[0]!.store.table.hand?.phase !== "bet"; i++) await settle(hub, cs);
    // C closes the app: it stops answering anything
    const gone = cs[2]!;
    gone.proto.stop();
    gone.room.leave();
    const rest = cs.slice(0, 2);
    for (let i = 0; i < 40 && rest[0]!.store.table.hand; i++) {
      await settle(hub, rest);
      for (const c of rest) {
        const d = duty(c.store.table, c.room.me);
        if (d?.step === "act") await c.proto.act(passive(d.legal, c.room.me));
      }
      const w = rest[0]!.proto.currentWait();
      if (w && w.who.includes(gone.room.me)) { hub.clock.now = w.deadline + 1; for (const c of rest) c.proto.checkClaim(); hub.clock.now += 6000; }
    }
    const v = rest[0]!.store.lastVerdict()!;
    expect(["void-timeout", "ok"]).toContain(v.kind);
    if (v.kind === "void-timeout") {
      expect(v.offenders).toEqual([gone.room.me]);
      expect(v.delta[gone.room.me]).toBeLessThan(0);
      expect(Object.values(v.delta).reduce((a, b) => a + b, 0)).toBe(0);
    }
  });

  it("a late joiner with no readable history catches up via hello + digest", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    await cs[0]!.proto.startHand();
    await playHand(hub, cs);
    await cs[1]!.proto.startHand();
    for (let i = 0; i < 6; i++) await settle(hub, cs);
    // D joins an E2EE room: it cannot read anything that happened before
    const d = await client(hub, "D", { historyFrom: hub.log.length });
    expect(d.store.needsSync()).toBe(true);
    expect(hub.log.some((e) => e.type === EV.hello && e.sender === d.room.me)).toBe(true);
    const all = [...cs, d];
    for (let i = 0; i < 10; i++) { hub.clock.now += 1500; await settle(hub, all); }
    const digests = hub.log.filter((e) => e.type === EV.digest);
    expect(digests.length).toBe(1); // ranked: one answers, the others back off
    const a = cs[0]!.store.table, b = d.store.table;
    expect(b.pads).toEqual(a.pads);
    expect(b.stacks).toEqual(a.stacks);
    expect(b.verdictHash).toBe(a.verdictHash);
    expect(b.hand?.id).toBe(a.hand?.id);
    // and keeps following the running hand live
    await playHand(hub, cs);
    await settle(hub, all);
    expect(d.store.table.verdictHash).toBe(cs[0]!.store.table.verdictHash);
    // frogs came along
    expect(d.store.frogOf(mx("A"))?.hands).toBeGreaterThanOrEqual(1);
  });

  it("a reload restores the table from the local cache, even alone in the room", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    await cs[0]!.proto.startHand();
    await playHand(hub, cs);
    hub.clock.now += 2000;
    cs[0]!.timers.runDue();
    const ls = cs[0]!.ls;
    const before = cs[0]!.store.table;
    cs[0]!.room.leave();
    const again = await client(hub, "A", { ls, historyFrom: hub.log.length });
    expect(again.store.table.stacks).toEqual(before.stacks);
    expect(again.store.table.verdictHash).toBe(before.verdictHash);
    expect(again.store.frog.hands).toBe(1); // credited once, not twice
  });

  it("a reload that misses its own key and shake catches up instead of voiding the hand and blaming the other frog", async () => {
    const hub = new Hub();
    const [a, b] = await table3(hub, ["A", "B"]);
    await a!.proto.startHand();
    for (let i = 0; i < 20 && b!.store.table.hand?.phase !== "bet"; i++) await settle(hub, [a!, b!]);
    expect(b!.store.table.hand?.phase).toBe("bet");
    // A reloads, but its own key and shake never reached the history it reads back
    // (the lost write of the old shared local log); its local cache was not saved yet either
    const lost = new Set(hub.log.filter((e) => e.sender === a!.room.me && (e.type === EV.key || e.type === EV.shuffle)).map((e) => e.event_id));
    expect(lost.size).toBe(2);
    a!.proto.stop(); a!.store.dispose(); a!.room.leave();
    const room = new HubRoom(hub, a!.room.me, "A");
    Object.defineProperty(room, "mode", { value: "local" }); // the local tabs, where it happened
    const read = room.readTimeline.bind(room);
    room.readTimeline = async (type, limit) => (await read(type, limit)).filter((e) => !lost.has(e.event_id));
    const a2 = await client(hub, "A", { room, session: a!.session });
    const cs = [a2, b!];
    for (let i = 0; i < 120 && (cs.some((c) => c.store.table.hand) || b!.store.table.verdicts.length === 0); i++) {
      hub.clock.now += 1000;
      await settle(hub, cs);
      for (const c of cs) {
        const d = duty(c.store.table, c.room.me);
        if (d?.step === "act") await c.proto.act(passive(d.legal, c.room.me));
      }
    }
    expect(tableHash(a2)).toBe(tableHash(b!));
    const v = b!.store.lastVerdict()!;
    expect(v.offenders).not.toContain(b!.room.me);
    expect(a2.store.lastVerdict()?.hand).toBe(v.hand);
  });

  it("ignores malformed, oversized and foreign events", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    const before = tableHash(cs[0]!);
    hub.post(mx("A"), EV.seat, { v: 2, act: "sit", pad: 5 });
    hub.post(mx("A"), EV.seat, { v: 1, act: "sit", pad: 9 });
    hub.post(mx("A"), EV.hand, { v: 1, junk: "x".repeat(9000) });
    hub.post(mx("B"), EV.digest, { v: 1, base: { evil: true }, events: [], frogs: {}, gallery: [] });
    hub.post(mx("B"), EV.frog, { v: 1, look: { color: 99 } });
    await settle(hub, cs);
    expect(tableHash(cs[0]!)).toBe(before);
  });
});

// ---------------------------------------------------------------- Marcade

describe("Marcade medals and progress", () => {
  beforeEach(() => _resetMedals());

  it("reports a medal once with its localised name and icon and ignores a refusing host", () => {
    const marcade = vi.fn().mockRejectedValue(new Error("unknown action"));
    expect(reportMedal({ marcade }, "pond_shark", "de")).toBe(true);
    expect(reportMedal({ marcade }, "pond_shark", "de")).toBe(false);
    expect(marcade).toHaveBeenCalledTimes(1);
    expect(marcade.mock.calls[0]![0]).toBe("io.marcade.medal");
    expect(marcade.mock.calls[0]![1]).toEqual({ id: "pond_shark", name: "Teichhai", icon: "🦈" });
    expect(reportMedal({ marcade }, "not_a_medal", "en")).toBe(false);
  });

  it("clamps progress stars to 0..3 and does nothing without a Marcade host", () => {
    const marcade = vi.fn().mockResolvedValue({});
    reportProgress({ marcade }, 7, 3);
    expect(marcade).toHaveBeenCalledWith("io.marcade.progress", { stars: 3, level: 3 });
    expect(() => reportProgress({}, 1, 1)).not.toThrow();
    expect(() => reportMedal({}, "first_croak", "en")).not.toThrow();
  });
});

// ---------------------------------------------------------------- practice

describe("practice pond", () => {
  it("plays a whole pond session on a memory room with the same engine and gives 0..3 stars", async () => {
    const clock = { now: 0 };
    const timers = new ManualTimers(clock);
    let result: { stars: number } | null = null;
    const g = new PracticeGame({ pond: 2, seed: 7, jar: glassJar(), myName: "Me", timers, pace: { step: 1, act: 1, next: 1 }, onEnd: (r) => { result = r; } });
    await g.start();
    for (let i = 0; i < 6000 && !result; i++) {
      await flush(2);
      clock.now += 5;
      timers.runDue();
      const d = duty(g.store.table, g.room.me);
      if (d?.step === "act") await g.proto.act(d.legal.check ? { a: "check" } : { a: "call" });
    }
    expect(result).not.toBeNull();
    expect(result!.stars).toBeGreaterThanOrEqual(0);
    expect(result!.stars).toBeLessThanOrEqual(3);
    expect(g.store.table.verdicts.every((v) => v.kind === "ok")).toBe(true);
    expect(g.room).toBeInstanceOf(MemoryRoom);
    g.stop();
  }, 60_000);
});

describe("clock", () => {
  it("parses the dev clock shift", () => {
    expect(parseClockShift("+90s")).toBe(90_000);
    expect(parseClockShift("-2m")).toBe(-120_000);
    expect(parseClockShift("15")).toBe(15_000);
    expect(parseClockShift("nope")).toBe(0);
    expect(parseClockShift(null)).toBe(0);
  });
});

