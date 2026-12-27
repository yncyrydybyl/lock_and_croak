import { describe, expect, it } from "vitest";
import { duty } from "@lockcroak/sim";
import { buildScene, diffScene, type Scene } from "../src/render/scene";
import { Hub, client, playHand, settle, type Client } from "./hub";

const sceneOf = (c: Client, verdict = c.store.fresh[c.store.fresh.length - 1] ?? null): Scene => buildScene({
  me: c.store.me, table: c.store.table, name: (u) => c.store.name(u), colorOf: (u) => c.store.colorOf(u), hatOf: () => 0,
  hole: c.proto.hole(), verdict, wait: null, four: false,
});

describe("scene and diffs (what the pond animates)", () => {
  it("names every lock, shake, key turn, flip, act and the verdict exactly once", async () => {
    const hub = new Hub();
    const cs: Client[] = [];
    for (const n of ["A", "B", "C"]) cs.push(await client(hub, n));
    for (let i = 0; i < 3; i++) await cs[i]!.proto.seat("sit", i * 2);
    await settle(hub, cs);
    const a = cs[0]!;
    let prev = sceneOf(a);
    expect(prev.seats.filter((s) => s.mxid).length).toBe(3);
    expect(prev.mePad).toBe(0);
    const seen = { locks: [] as string[], shakes: [] as string[], keys: 0, flips: [] as number[], acts: 0, verdicts: 0, newHands: 0 };
    const look = () => {
      const s = sceneOf(a);
      const d = diffScene(prev, s);
      seen.locks.push(...d.locks); seen.shakes.push(...d.shakes); seen.keys += d.keyTurns.length;
      seen.flips.push(...d.flips); seen.acts += d.acts.length; seen.verdicts += d.verdict ? 1 : 0; seen.newHands += d.newHand ? 1 : 0;
      prev = s;
    };
    await a.proto.startHand();
    for (let i = 0; i < 300; i++) {
      await settle(hub, cs);
      look();
      if (!a.store.table.hand && a.store.table.verdicts.length) break;
      for (const c of cs) { const d = duty(c.store.table, c.room.me); if (d?.step === "act") { await c.proto.act(d.legal.check ? { a: "check" } : { a: "call" }); look(); } }
    }
    look();
    const v = a.store.lastVerdict()!;
    expect(v.kind).toBe("ok");
    expect(seen.newHands).toBe(1);
    expect(new Set(seen.locks).size).toBe(3);
    expect(seen.locks.length).toBe(3);
    expect(seen.shakes.length).toBe(3);
    expect(seen.flips).toEqual(v.board);
    expect(seen.verdicts).toBe(1);
    expect(seen.acts).toBeGreaterThan(0);
    // after the hand everybody's audited cards are face up, and the board stays until the next hand
    const s = sceneOf(a);
    expect(s.board).toEqual(v.board);
    for (const seat of s.seats.filter((x) => x.mxid)) expect(seat.shown).toHaveLength(2);
  });

  it("a fresh scene with no previous one animates nothing", async () => {
    const hub = new Hub();
    const c = await client(hub, "A");
    const d = diffScene(null, sceneOf(c));
    expect(d).toEqual({ newHand: false, locks: [], shakes: [], keyTurns: [], flips: [], acts: [], verdict: null });
    void playHand;
  });
});
