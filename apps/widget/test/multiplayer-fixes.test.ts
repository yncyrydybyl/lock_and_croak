/**
 * Regression tests for the bugs the two-homeserver multiplayer test found (Element Web on one
 * server, next.marcade.app on another): one test per bug, each fails on the code before the fix.
 */
import { describe, expect, it, vi } from "vitest";
import { EV, duty } from "@lockcroak/sim";
import { CREATE, POWER, FROG, startCapabilities } from "../src/net/capabilities";
import { canOpenState, canSendState, privilegedCreators, userLevel } from "../src/net/power";
import {
  LocalRoom, MatrixRoom, MemoryRoom, _setWidgetApiFactory, connectRoom, latestState, newWidgetApi, resolveRoom,
  type RoomEvent, type WidgetApiLike,
} from "../src/net/room";
import { glassJar } from "../src/jar";
import { Store } from "../src/state";
import { Hub, HubRoom, MemStorage, client, settle, tableHash, type Client } from "./hub";

const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

/** a widget API fake whose host can stay silent or answer, and that remembers sent events */
function hostApi(o: { roomId?: string; sender?: string } = {}) {
  const handlers = new Map<string, ((ev: CustomEvent) => void)[]>();
  const once = new Map<string, (() => void)[]>();
  const sent: { type: string; content: unknown; event_id: string }[] = [];
  const api = {
    caps: [] as string[],
    widgetIdFromHost: null as string | null,
    requestCapability: vi.fn((c: string) => { api.caps.push(c); }),
    requestCapabilities: vi.fn(),
    updateRequestedCapabilities: vi.fn(async () => undefined),
    hasCapability: vi.fn(() => true),
    on: vi.fn((name: string, f: (ev: CustomEvent) => void) => { handlers.set(name, [...(handlers.get(name) ?? []), f]); }),
    once: vi.fn((name: string, f: () => void) => { once.set(name, [...(once.get(name) ?? []), f]); }),
    start: vi.fn(),
    sendContentLoaded: vi.fn(async () => undefined),
    readStateEvents: vi.fn(async () => [] as unknown[]),
    readRoomEvents: vi.fn(async (type: string) => sent.filter((e) => e.type === type).reverse()
      .map((e) => ({ ...e, sender: o.sender ?? "@mira:marcade.app", room_id: o.roomId ?? "!pond:blackpony.club", origin_server_ts: 1 }))),
    sendStateEvent: vi.fn(async () => ({})),
    sendRoomEvent: vi.fn(async (type: string, content: unknown) => { const e = { type, content, event_id: `$s${sent.length}` }; sent.push(e); return { event_id: e.event_id }; }),
    transport: {
      send: vi.fn(async () => ({})), reply: vi.fn(), timeoutSeconds: 10, stop: vi.fn(),
      get widgetId() { return api.widgetIdFromHost; },
    },
    /** the host's first request: capabilities (names the widget id), then ready */
    answer(widgetId = "w-from-host") {
      api.widgetIdFromHost = widgetId;
      for (const f of handlers.get("action:capabilities") ?? []) f({ detail: { data: {} }, preventDefault: vi.fn() } as unknown as CustomEvent);
      for (const f of once.get("ready") ?? []) f();
    },
  };
  return api;
}

const framed = { parent: {} } as unknown as Window;

// ---------------------------------------------------------------- bug 1

describe("bug 1: a framed widget whose URL lost its settings", () => {
  it("talks the widget API anyway instead of silently falling back to the offline room", () => {
    const orig = newWidgetApi;
    const api = hostApi();
    const made: (string | null)[] = [];
    _setWidgetApiFactory((id) => { made.push(id); return api as unknown as WidgetApiLike; });
    try {
      const r = connectRoom(new URLSearchParams(""), undefined, framed);
      expect(r.mode).toBe("matrix");
      expect(made).toEqual([null]); // matrix-widget-api adopts the host's widget id
      expect((r as MatrixRoom).missing).toEqual(["widgetId", "userId", "roomId"]);
      // the capability list is still requested synchronously
      expect(api.caps).toEqual(startCapabilities(""));
      // content_loaded waits for a widget id (it would be rejected without one)
      expect(api.sendContentLoaded).not.toHaveBeenCalled();
    } finally { _setWidgetApiFactory(orig); }
  });

  it("a silent host: plays offline and carries a visible warning", async () => {
    vi.stubGlobal("localStorage", new MemStorage());
    try {
      const api = hostApi();
      const q = new URLSearchParams("name=A");
      const m = new MatrixRoom(api as unknown as WidgetApiLike, q);
      const r = await resolveRoom(m, q, undefined, 20);
      expect(r).toBeInstanceOf(LocalRoom);
      expect(r.warning).toBe("noWidgetSettings");
      expect(api.transport.stop).toHaveBeenCalled();
      r.close?.();
    } finally { vi.unstubAllGlobals(); }
  });

  it("a host that answers: connects, learning widget id, user and room from the host", async () => {
    const api = hostApi({ sender: "@mira:marcade.app", roomId: "!pond:blackpony.club" });
    const q = new URLSearchParams("");
    const m = new MatrixRoom(api as unknown as WidgetApiLike, q);
    const p = resolveRoom(m, q, undefined, 1000);
    api.answer("w-from-host");
    const r = await p;
    expect(r).toBe(m);
    expect(r.warning).toBeUndefined();
    expect(r.me).toBe("@mira:marcade.app");
    expect(r.roomId).toBe("!pond:blackpony.club");
    expect(r.widgetId).toBe("w-from-host");
    await flush();
    expect(api.sendContentLoaded).toHaveBeenCalled();
  });

  it("a complete URL is used as it is (no probe, no extra event)", async () => {
    const api = hostApi();
    const q = new URLSearchParams("widgetId=w&userId=@a:x.org&roomId=!r:x.org");
    const m = new MatrixRoom(api as unknown as WidgetApiLike, q);
    expect(await resolveRoom(m, q, undefined, 10)).toBe(m);
    expect(api.sendRoomEvent).not.toHaveBeenCalled();
  });

  it("the Marcade Player's own template (matrix_user_id, matrix_display_name) is understood", () => {
    const api = hostApi();
    const m = new MatrixRoom(api as unknown as WidgetApiLike, new URLSearchParams("matrix_widget_id=w&matrix_user_id=@n:marcade.app&matrix_room_id=!r:x&matrix_display_name=nils"));
    expect(m.me).toBe("@n:marcade.app");
    expect(m.myName).toBe("nils");
    expect(m.missing).toEqual([]);
  });
});

// ---------------------------------------------------------------- bug 2

async function table3(hub: Hub): Promise<Client[]> {
  const cs: Client[] = [];
  for (const n of ["A", "B", "C"]) cs.push(await client(hub, n));
  for (let i = 0; i < cs.length; i++) await cs[i]!.proto.seat("sit", i * 2);
  await settle(hub, cs);
  return cs;
}

describe("bug 2: a client whose host dropped the last event", () => {
  it("re-reads the history before claiming and does not claim against a frog that already acted", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    await cs[0]!.proto.startHand();
    for (let i = 0; i < 20 && cs[0]!.store.table.hand?.phase !== "bet"; i++) await settle(hub, cs);
    const t = cs[0]!.store.table;
    const actorId = t.hand!.bet.seats[t.hand!.bet.actor]!.id;
    const actor = cs.find((c) => c.room.me === actorId)!;
    const stale = cs.find((c) => c !== actor)!;
    const deadline = stale.proto.currentWait()!.deadline;
    // the actor acts late in its wait, and the stale client's host never delivers that act
    const deliver = stale.room.deliver.bind(stale.room);
    stale.room.deliver = (e: RoomEvent) => { if (e.type === EV.act && e.sender === actorId) return; deliver(e); };
    hub.clock.now = deadline - 200;
    const d = duty(actor.store.table, actorId)!;
    expect(d.step).toBe("act");
    expect(await actor.proto.act(d.legal.check ? { a: "check" } : { a: "call" })).toBe(true);
    await settle(hub, [actor]);
    // the stale client still waits for the actor: it saw no later event, so no hole either
    expect(stale.proto.currentWait()!.who).toContain(actorId);
    expect(stale.store.handGap()).toBe(false);
    hub.clock.now = deadline + 1;
    stale.proto.checkClaim();
    hub.clock.now += 5500;
    await settle(hub, [stale]);
    expect(hub.log.filter((e) => e.type === EV.claim)).toEqual([]);
    // and it caught up on the way
    expect(tableHash(stale)).toBe(tableHash(actor));
  });

  it("still claims when the frog really did not act (the protocol's timeout keeps working)", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    await cs[0]!.proto.startHand();
    for (let i = 0; i < 20 && cs[0]!.store.table.hand?.phase !== "bet"; i++) await settle(hub, cs);
    const t = cs[0]!.store.table;
    const actorId = t.hand!.bet.seats[t.hand!.bet.actor]!.id;
    const other = cs.find((c) => c.room.me !== actorId)!;
    hub.clock.now = other.proto.currentWait()!.deadline + 1;
    other.proto.checkClaim();
    hub.clock.now += 5500;
    await settle(hub, [other]);
    const claims = hub.log.filter((e) => e.type === EV.claim);
    expect(claims.map((e) => e.sender)).toEqual([other.room.me]);
  });

  it("a host that refuses the read: asks the others (hello) first, claims on the next round", async () => {
    const hub = new Hub();
    const cs = await table3(hub);
    await cs[0]!.proto.startHand();
    for (let i = 0; i < 20 && cs[0]!.store.table.hand?.phase !== "bet"; i++) await settle(hub, cs);
    const t = cs[0]!.store.table;
    const actorId = t.hand!.bet.seats[t.hand!.bet.actor]!.id;
    const other = cs.find((c) => c.room.me !== actorId)!;
    other.room.readTimeline = async () => { throw new Error("M_FORBIDDEN"); };
    hub.clock.now = other.proto.currentWait()!.deadline + 25_000; // past the hello rate limit too
    other.proto.checkClaim();
    hub.clock.now += 5500;
    await settle(hub, [other]);
    expect(hub.log.some((e) => e.type === EV.claim)).toBe(false);
    expect(hub.log.some((e) => e.type === EV.hello && e.sender === other.room.me)).toBe(true);
    hub.clock.now += 11_000;
    other.proto.checkClaim();
    hub.clock.now += 5500;
    await settle(hub, [other]);
    expect(hub.log.filter((e) => e.type === EV.claim).map((e) => e.sender)).toEqual([other.room.me]);
  });
});

// ---------------------------------------------------------------- bug 3

const pl = (ts: number, users: Record<string, number>, events: Record<string, number> = {}): RoomEvent =>
  ({ type: POWER, sender: "@alice:x", state_key: "", content: { users, events, users_default: 0, state_default: 50 }, event_id: `$pl${ts}`, ts });

describe("bug 3: state read back in any order", () => {
  it("latestState keeps the newest event per (type, state_key) by origin_server_ts", () => {
    const newest = pl(300, { "@alice:x": 100 }, { [FROG]: 0 });
    const got = latestState([newest, pl(200, { "@alice:x": 100 }), pl(100, { "@alice:x": 100 })]);
    expect(got).toEqual([newest]);
    expect(latestState([pl(100, {}), newest])).toEqual([newest]);
  });

  it("MatrixRoom.readState: a host answering newest first (rust-sdk /messages) gives the current power levels", async () => {
    const api = hostApi();
    const old = pl(100, { "@alice:x": 100 });
    const cur = pl(300, { "@alice:x": 100 }, { [FROG]: 0 });
    api.readStateEvents.mockResolvedValue([cur, old].map((e) => ({ ...e, origin_server_ts: e.ts })));
    const m = new MatrixRoom(api as unknown as WidgetApiLike, new URLSearchParams("widgetId=w&userId=@a:x&roomId=!r:x"));
    const got = await m.readState(POWER, "");
    expect(got.map((e) => e.event_id)).toEqual([cur.event_id]);
  });

  it("the store keeps the newest power levels even when an older one arrives later", async () => {
    const hub = new Hub();
    const room = new HubRoom(hub, "@bob:x", "bob");
    const cur = pl(300, { "@alice:x": 100 }, { [FROG]: 0 });
    room.readState = async (type) => (type === POWER ? [cur, pl(100, { "@alice:x": 100 })] : []);
    const store = new Store(room, { jar: glassJar(), storage: new MemStorage(), now: () => hub.clock.now });
    await store.load();
    expect(store.power).toEqual(cur.content);
    expect(canSendState(store.power, "@bob:x", FROG)).toBe(true);
    store.ingest(pl(50, { "@alice:x": 100 }));
    expect(store.power).toEqual(cur.content);
    store.dispose();
  });

  it("MemoryRoom.readState answers the latest state only", async () => {
    const m = new MemoryRoom("@me:p", "me");
    m.post("@me:p", FROG, { a: 1 }, "@me:p");
    m.post("@me:p", FROG, { a: 2 }, "@me:p");
    expect((await m.readState(FROG)).map((e) => e.content.a)).toEqual([2]);
  });
});

// ---------------------------------------------------------------- bug 4

describe("bug 4: room version 12 creators", () => {
  const create = (room_version: string, extra: Record<string, unknown> = {}) => ({ sender: "@alice:bp", content: { room_version, ...extra } });
  // a v12 room: alice created it, so she is NOT in power_levels.users
  const v12pl = { users: { "@mod:bp": 50 }, users_default: 0, state_default: 50, events: { [POWER]: 100 } };

  it("the creator and additional_creators have top power; earlier versions keep power_levels", () => {
    const c = privilegedCreators(create("12", { additional_creators: ["@carol:bp", 7] }));
    expect([...c].sort()).toEqual(["@alice:bp", "@carol:bp"]);
    expect(userLevel(v12pl, "@alice:bp", c)).toBe(Infinity);
    expect(userLevel(v12pl, "@carol:bp", c)).toBe(Infinity);
    expect(userLevel(v12pl, "@mod:bp", c)).toBe(50);
    expect(canSendState(v12pl, "@alice:bp", FROG, c)).toBe(true);
    expect(canSendState(null, "@alice:bp", FROG, c)).toBe(true);
    expect(privilegedCreators(create("11")).size).toBe(0);
    expect(privilegedCreators(create("org.matrix.hydra.11")).has("@alice:bp")).toBe(true);
    expect(privilegedCreators(null).size).toBe(0);
  });

  it("the creator of a v12 room gets 'Let everyone save', a plain member does not", () => {
    const c = privilegedCreators(create("12"));
    expect(canOpenState(v12pl, "@alice:bp", FROG, c)).toBe(true);
    expect(canOpenState(v12pl, "@bob:bp", FROG, c)).toBe(false);
    expect(canOpenState(v12pl, "@mod:bp", FROG, c)).toBe(false); // 50 < 100 for power levels
    // already open for everyone: no button
    expect(canOpenState({ ...v12pl, events: { ...v12pl.events, [FROG]: 0 } }, "@alice:bp", FROG, c)).toBe(false);
    // without the create event alice counts as users_default (the old bug)
    expect(canOpenState(v12pl, "@alice:bp", FROG)).toBe(false);
  });

  it("the store reads m.room.create (new read-only capability) and knows the creators", async () => {
    expect(startCapabilities("")).toContain(`org.matrix.msc2762.receive.state_event:${CREATE}#`);
    const hub = new Hub();
    const room = new HubRoom(hub, "@alice:bp", "alice");
    room.readState = async (type) => (type === CREATE
      ? [{ type: CREATE, sender: "@alice:bp", state_key: "", content: { room_version: "12" }, event_id: "$c", ts: 1 }]
      : type === POWER ? [{ type: POWER, sender: "@alice:bp", state_key: "", content: v12pl, event_id: "$p", ts: 2 }] : []);
    const sendState = vi.spyOn(room, "sendState");
    const store = new Store(room, { jar: glassJar(), storage: new MemStorage(), now: () => hub.clock.now });
    await store.load();
    expect(store.creators.has("@alice:bp")).toBe(true);
    // her frog goes to state, not to the timeline fallback
    await store.publishFrog();
    expect(sendState).toHaveBeenCalledWith(FROG, "@alice:bp", expect.anything());
    store.dispose();
  });
});
