/**
 * The pond (PixiJS v8): a round lily-pad table on a moonlit pond. Up to 6 pads with a frog, its
 * stack and its bet; the glass jar in the middle with every frog's padlock; the board on a big leaf;
 * pots as puddles of pebbles; my two cards big at the bottom.
 *
 * It plays the scene diffs (render/scene.ts): padlocks snap on, the jar wobbles on every shake,
 * keys turn with a glint, cards flip, pebbles hop in arcs, and at the end every lock pops and lights
 * green (or turns red and rattles). Life: damped springs on every frog (squash K 380, tilt K 260,
 * damping ratio 0.3), blinks and glances at whoever acts, fireflies, the dragonfly circling the
 * acting pad (orange in the grace period). Reduced motion stops idle life and cuts tweens to 60 ms.
 *
 * Design space: a 380 x 520 table box, fitted into the viewport the UI leaves free.
 */
import "pixi.js/unsafe-eval";
import { Application, Circle, Container, Graphics, Text } from "pixi.js";
import type { Card, Verdict } from "@lockcroak/sim";
import { audio, CROAK_RATE } from "../audio/engine";
import {
  FROGS, PAL, PEBBLES, drawButtonChip, drawDragonfly, drawJar, drawJarCards, drawKeyGlint, drawLock, drawMoon, drawPad,
  drawPebble, drawPuddle, makeCard, makeFrog, type FrogParts,
} from "./art";
import { diffScene, type Scene, type SceneSeat } from "./scene";

const BW = 380, BH = 520;
const SLOT: readonly [number, number][] = [[190, 458], [48, 362], [48, 138], [190, 44], [332, 138], [332, 362]];
const JAR: [number, number] = [190, 160];
const BOARD_Y = 258;
const POT: [number, number] = [190, 334];
const PAD_R = 34, FROG_R = 19;

const motionQ = typeof matchMedia !== "undefined" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
let reduced = !!motionQ?.matches;
motionQ?.addEventListener?.("change", (e) => { reduced = e.matches; });
export const isReduced = () => reduced;

const easeOut = (k: number) => 1 - (1 - k) ** 3;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const easeBack = (k: number) => { const c1 = 1.6, c3 = c1 + 1; return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2; };
const linear = (k: number) => k;
type Tw = { t0: number; dur: number; step: (k: number) => void; ease: (k: number) => number; done?: () => void };

const SQ_K = 380, SQ_D = 2 * 0.3 * Math.sqrt(380);
const TL_K = 260, TL_D = 2 * 0.3 * Math.sqrt(260);

interface PadView {
  slot: number;
  root: Container;
  pad: Graphics;
  frogBox: Container;
  frog: FrogParts | null;
  frogKey: string;
  name: Text;
  stack: Text;
  bet: Text;
  chip: Graphics;
  cards: Container;
  cardsKey: string;
  lock: Graphics;
  bubble: Container;
  bubbleUntil: number;
  // springs
  q: number; vq: number; r: number; vr: number; hop: number;
  blinkAt: number; blinkUntil: number;
  lookX: number; lookY: number;
  sacUntil: number;
  mxid: string | null;
}

export interface PondHandlers {
  onPad(pad: number): void;
  onMyFrog?(): void;
}

export class PondView {
  app = new Application();
  private host: HTMLElement;
  private world = new Container();
  private sky = new Container();
  private table = new Container();
  private fxLayer = new Container();
  private moon = new Graphics();
  private flies: { g: Graphics; x: number; y: number; vx: number; vy: number; ph: number }[] = [];
  private ripples = new Graphics();
  private rippleList: { x: number; y: number; t0: number }[] = [];
  private leaf = new Graphics();
  private jarBox = new Container();
  private jar = new Graphics();
  private jarCards = new Graphics();
  private jarLocks = new Container();
  private lockMap = new Map<string, { c: Container; g: Graphics; key: Graphics; color: number }>();
  private boardBox = new Container();
  private boardKey = "";
  private potBox = new Container();
  private potG = new Graphics();
  private potT: Text;
  private holeBox = new Container();
  private holeKey = "";
  private dragon = new Graphics();
  private dragonHurry = false;
  private pads: PadView[] = [];
  private tweens: Tw[] = [];
  private scene: Scene | null = null;
  private ro: ResizeObserver | null = null;
  private vw = 0; private vh = 0;
  private view = { x: 0, y: 0, w: 0, h: 0 };
  private k = 1;
  private now = () => performance.now();
  private serverNow: () => number = Date.now;
  ready: Promise<void>;
  private dead = false;
  private label: (key: "check" | "fold" | "call" | "bet" | "raise" | "allin", n?: number) => string = (k) => k;

  constructor(host: HTMLElement, private h: PondHandlers) {
    this.host = host;
    this.potT = new Text({ text: "", style: { fontFamily: "Fredoka, Nunito, sans-serif", fontWeight: "600", fontSize: 15, fill: PAL.moon, stroke: { color: PAL.ink, width: 4 } } });
    this.ready = this.init();
  }

  setLabels(f: (key: "check" | "fold" | "call" | "bet" | "raise" | "allin", n?: number) => string) { this.label = f; }
  setServerClock(f: () => number) { this.serverNow = f; }
  /** the home screen shows only the moonlit water (no pads, jar or leaf under the menu) */
  setTableVisible(on: boolean) { this.world.visible = on; }
  private sitHints = true;
  /** '+' on free pads only where tapping one seats you (not in practice) */
  setSitHints(on: boolean) {
    if (on === this.sitHints) return;
    this.sitHints = on;
    for (const v of this.pads) v.frogKey = "redraw";
    if (this.scene) this.paintPads(this.scene);
  }

  private async init() {
    await this.app.init({ backgroundAlpha: 0, antialias: true, resolution: Math.min(devicePixelRatio || 1, 2), autoDensity: true, width: 10, height: 10 });
    if (this.dead) return;
    this.host.appendChild(this.app.canvas);
    this.app.stage.addChild(this.sky, this.world);
    this.sky.addChild(this.moon, this.ripples);
    this.world.addChild(this.table, this.fxLayer);
    this.build();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.host);
    this.resize();
    this.app.ticker.add(() => this.frame());
  }

  /** the part of the canvas the table may use (the UI keeps the rest for its panels) */
  setViewport(r: { x: number; y: number; w: number; h: number }) {
    this.view = r;
    this.layout();
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h || !this.app.renderer) return;
    this.vw = w; this.vh = h;
    this.app.renderer.resize(w, h);
    if (!this.view.w) this.view = { x: 0, y: 0, w, h };
    this.layout();
  }

  private layout() {
    if (!this.vw) return;
    const v = this.view.w ? this.view : { x: 0, y: 0, w: this.vw, h: this.vh };
    this.k = Math.max(0.3, Math.min(v.w / BW, v.h / BH));
    this.world.scale.set(this.k);
    this.world.position.set(v.x + (v.w - BW * this.k) / 2, v.y + (v.h - BH * this.k) / 2);
    this.moon.position.set(this.vw * 0.84, Math.min(70, this.vh * 0.1));
    drawMoon(this.moon, Math.max(14, Math.min(30, this.vw * 0.05)));
    for (const f of this.flies) { f.x = Math.random() * this.vw; f.y = Math.random() * this.vh; }
  }

  // ------------------------------------------------------------ static build

  private build() {
    // the board leaf
    this.leaf.ellipse(190, BOARD_Y + 4, 168, 62).fill({ color: PAL.ink, alpha: 0.25 });
    this.leaf.moveTo(190, BOARD_Y - 40).arc(190, BOARD_Y, 160, -Math.PI / 2 + 0.05, Math.PI * 1.5 - 0.05).closePath();
    this.leaf.fill(0x5aa65e).stroke({ width: 2.6, color: PAL.ink });
    this.leaf.scale.set(1, 0.36);
    this.leaf.position.set(0, BOARD_Y * 0.64);
    this.table.addChild(this.leaf);
    // jar
    this.jarBox.position.set(...JAR);
    drawJar(this.jar, 58);
    drawJarCards(this.jarCards, 58, 52);
    this.jarBox.addChild(this.jarCards, this.jar, this.jarLocks);
    this.table.addChild(this.jarBox);
    // board + pots + hole
    this.boardBox.position.set(190, BOARD_Y);
    this.potBox.position.set(...POT);
    this.potT.anchor.set(0.5);
    this.potT.position.set(0, 24);
    this.potBox.addChild(this.potG, this.potT);
    this.table.addChild(this.boardBox, this.potBox);
    for (let s = 0; s < 6; s++) this.pads.push(this.makePad(s));
    this.table.addChild(this.holeBox);
    this.dragon.visible = false;
    drawDragonfly(this.dragon, 16, false);
    this.table.addChild(this.dragon);
    // fireflies
    for (let i = 0; i < 14; i++) {
      const g = new Graphics();
      g.circle(0, 0, 5).fill({ color: PAL.firefly, alpha: 0.18 });
      g.circle(0, 0, 2).fill(PAL.firefly);
      this.sky.addChild(g);
      this.flies.push({ g, x: Math.random() * 800, y: Math.random() * 800, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, ph: Math.random() * 6 });
    }
  }

  private makePad(slot: number): PadView {
    const [x, y] = SLOT[slot]!;
    const root = new Container();
    root.position.set(x, y);
    const pad = new Graphics();
    drawPad(pad, PAD_R, false, true);
    const frogBox = new Container();
    frogBox.position.set(0, 2);
    const style = { fontFamily: "Nunito, sans-serif", fontWeight: "800" as const, fontSize: 12, fill: PAL.moon, stroke: { color: PAL.ink, width: 3.5 } };
    const name = new Text({ text: "", style });
    name.anchor.set(0.5, 0);
    name.position.set(0, PAD_R - 4);
    const stack = new Text({ text: "", style: { ...style, fontFamily: "Fredoka, Nunito, sans-serif", fontWeight: "600" as const, fontSize: 12, fill: 0xd8f5ff } });
    stack.anchor.set(0.5, 0);
    stack.position.set(0, PAD_R + 10);
    const bet = new Text({ text: "", style: { ...style, fontFamily: "Fredoka, Nunito, sans-serif", fontWeight: "600" as const, fontSize: 13, fill: PAL.firefly } });
    bet.anchor.set(0.5);
    const chip = new Graphics();
    drawButtonChip(chip, 7);
    chip.position.set(PAD_R * 0.8, -PAD_R * 0.6);
    chip.visible = false;
    const cards = new Container();
    const lock = new Graphics();
    lock.position.set(-PAD_R * 0.85, -PAD_R * 0.5);
    lock.visible = false;
    const bubble = new Container();
    bubble.visible = false;
    bubble.position.set(0, -PAD_R - 14);
    root.addChild(pad, cards, frogBox, lock, chip, name, stack, bet, bubble);
    // toward the centre for bets and small cards; the top pad has its name below it, so its cards go
    // to its right and its bet to its left, clear of the labels
    const cx = 190 - x, cy = BOARD_Y - y, d = Math.hypot(cx, cy) || 1;
    if (slot === 3) {
      cards.position.set(PAD_R + 22, 2);
      bet.position.set(-PAD_R - 22, 4);
    } else {
      bet.position.set((cx / d) * (PAD_R + 16), (cy / d) * (PAD_R + 14));
      cards.position.set((cx / d) * (PAD_R + 6) + (slot === 0 ? -PAD_R - 18 : 0), (cy / d) * (PAD_R - 6));
    }
    root.eventMode = "static";
    root.cursor = "pointer";
    root.hitArea = new Circle(0, 0, PAD_R + 8);
    const v: PadView = {
      slot, root, pad, frogBox, frog: null, frogKey: "init", name, stack, bet, chip, cards, cardsKey: "", lock, bubble, bubbleUntil: 0,
      q: 0, vq: 0, r: 0, vr: 0, hop: 0, blinkAt: this.now() + 1000 + Math.random() * 4000, blinkUntil: 0, lookX: 0, lookY: 0, sacUntil: 0, mxid: null,
    };
    root.on("pointertap", () => {
      const s = this.seatAt(slot);
      if (!s) return;
      if (!s.mxid) this.h.onPad(s.pad);
      else { this.croak(v, s.color); if (s.me) this.h.onMyFrog?.(); }
    });
    this.table.addChild(root);
    return v;
  }

  private padOfSlot(slot: number): number {
    const me = this.scene?.mePad ?? -1;
    return me >= 0 ? (slot + me) % 6 : slot;
  }
  private slotOfPad(pad: number): number {
    const me = this.scene?.mePad ?? -1;
    return me >= 0 ? (pad - me + 6) % 6 : pad;
  }
  private seatAt(slot: number): SceneSeat | null { return this.scene?.seats[this.padOfSlot(slot)] ?? null; }
  private viewOf(mxid: string): PadView | null {
    const s = this.scene?.seats.find((x) => x.mxid === mxid);
    return s ? this.pads[this.slotOfPad(s.pad)]! : null;
  }

  // ------------------------------------------------------------ scene

  apply(s: Scene) {
    const prev = this.scene;
    this.scene = s;
    if (!this.app.renderer) return;
    const d = diffScene(prev, s);
    this.paintPads(s);
    this.paintBoard(s, d.flips);
    this.paintPots(s);
    this.paintHole(s);
    if (d.newHand || (!s.hand && prev?.hand && !d.verdict)) this.clearLocks();
    this.syncLocks(s);
    for (const m of d.locks) this.lockSnap(m);
    d.shakes.forEach((m, i) => this.shake(m, i * 260));
    for (const m of d.keyTurns) this.keyTurn(m);
    for (const a of d.acts) this.actFx(a);
    if (d.verdict) this.verdictFx(d.verdict);
    if (d.newHand) audio.play("flip", { gain: 0.5 });
  }

  private paintPads(s: Scene) {
    for (let slot = 0; slot < 6; slot++) {
      const v = this.pads[slot]!;
      const seat = this.seatAt(slot)!;
      v.mxid = seat.mxid;
      const acting = !!seat.mxid && s.actor === seat.mxid;
      drawPad(v.pad, PAD_R, acting || seat.me, !seat.mxid);
      v.root.cursor = seat.mxid || this.sitHints ? "pointer" : "default";
      const fk = seat.mxid ? `${seat.mxid}|${seat.color}|${seat.hat}` : this.sitHints ? "+" : "";
      if (fk !== v.frogKey) {
        v.frogKey = fk;
        v.frogBox.removeChildren().forEach((c) => c.destroy({ children: true }));
        v.frog = null;
        if (seat.mxid) {
          v.frog = makeFrog(seat.color, seat.hat, FROG_R);
          v.frogBox.addChild(v.frog.root);
          if (this.scene) this.pop(v.frogBox);
        } else if (this.sitHints) {
          const plus = new Graphics();
          plus.circle(0, 0, 12).fill({ color: PAL.moon, alpha: 0.18 }).stroke({ width: 2, color: PAL.moon, alpha: 0.6 });
          plus.moveTo(-5, 0).lineTo(5, 0).moveTo(0, -5).lineTo(0, 5).stroke({ width: 2.4, color: PAL.moon, cap: "round" });
          v.frogBox.addChild(plus);
        }
      }
      v.frogBox.alpha = seat.out || seat.folded ? 0.5 : 1;
      v.name.text = seat.mxid ? seat.name : "";
      v.stack.text = seat.mxid ? `${seat.stack}` + (seat.allIn ? " ✦" : "") : "";
      v.bet.text = seat.street > 0 ? `${seat.street}` : "";
      v.chip.visible = seat.button;
      // small cards next to other frogs: backs while in the hand, faces when shown
      const ck = seat.me ? "" : seat.shown ? `s${seat.shown.join(",")}|${s.four}` : seat.inHand && !seat.folded && s.hand && s.phase !== "keys" && s.phase !== "shuffle" ? "b" : "";
      if (ck !== v.cardsKey) {
        v.cardsKey = ck;
        v.cards.removeChildren().forEach((c) => c.destroy({ children: true }));
        if (ck === "b" || ck.startsWith("s")) {
          const w = ck === "b" ? 17 : 26;
          [0, 1].forEach((i) => {
            const c = makeCard(w, ck === "b" ? null : seat.shown![i]!, s.four);
            c.position.set((i - 0.5) * w * 0.7, 0);
            c.rotation = (i - 0.5) * 0.25;
            v.cards.addChild(c);
          });
          if (ck.startsWith("s")) this.pop(v.cards);
        }
      }
    }
  }

  private paintBoard(s: Scene, flips: Card[]) {
    const key = s.board.join(",") + "|" + s.four;
    if (key === this.boardKey) return;
    this.boardKey = key;
    this.boardBox.removeChildren().forEach((c) => c.destroy({ children: true }));
    const w = 46;
    s.board.forEach((card, i) => {
      const c = makeCard(w, card, s.four);
      c.position.set((i - 2) * 53, 0);
      this.boardBox.addChild(c);
      const k = flips.indexOf(card);
      if (k >= 0) {
        c.scale.x = 0.01;
        this.tween(220, (e) => { if (!c.destroyed) c.scale.x = Math.max(0.01, e); }, easeOut, k * 140);
        setTimeout(() => audio.play("flip", { rate: 0.95 + Math.random() * 0.1 }), reduced ? 0 : k * 140);
      }
    });
  }

  private paintPots(s: Scene) {
    const total = s.pots.reduce((a, b) => a + b, 0);
    drawPuddle(this.potG, 22, total);
    this.potT.text = total > 0 ? `${total}` : "";
  }

  private paintHole(s: Scene) {
    // my cards: private during the hand, from the audit after it
    const cards = s.hole ?? s.seats.find((x) => x.me)?.shown ?? null;
    const key = (cards ?? []).join(",") + "|" + s.four + "|" + s.mePad;
    if (key === this.holeKey) return;
    const had = this.holeKey.startsWith("|") || this.holeKey === "";
    this.holeKey = key;
    this.holeBox.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (!cards || s.mePad < 0) return;
    const [x, y] = SLOT[0]!;
    cards.forEach((card, i) => {
      const c = makeCard(54, card, s.four);
      c.position.set(x + 70 + i * 34, y - 18 + i * 4);
      c.rotation = -0.12 + i * 0.22;
      this.holeBox.addChild(c);
      if (had) {
        c.scale.set(0.01, 1);
        this.tween(260, (e) => { if (!c.destroyed) c.scale.set(Math.max(0.01, e), 1); }, easeOut, i * 160);
      }
    });
  }

  // ------------------------------------------------------------ jar locks

  private clearLocks() {
    for (const l of this.lockMap.values()) l.c.destroy({ children: true });
    this.lockMap.clear();
    drawJarCards(this.jarCards, 58, 52);
  }

  private syncLocks(s: Scene) {
    // keep the ring in deal order, positions spread around the jar
    const ms = s.keys;
    const n = Math.max(ms.length, 1);
    ms.forEach((m, i) => {
      let l = this.lockMap.get(m);
      const seat = s.seats.find((x) => x.mxid === m);
      const color = FROGS[(seat?.color ?? 0) % 6]!.body;
      if (!l) {
        const c = new Container();
        const g = new Graphics();
        drawLock(g, color, 16, "on");
        const key = new Graphics();
        drawKeyGlint(key, 14);
        key.visible = false;
        key.position.set(10, 6);
        c.addChild(g, key);
        this.jarLocks.addChild(c);
        l = { c, g, key, color };
        this.lockMap.set(m, l);
      }
      const a = Math.PI * 0.95 + (i / Math.max(n - 1, 1)) * Math.PI * 1.1 * (n > 1 ? 1 : 0);
      l.c.position.set(Math.cos(a) * 40, 6 + Math.sin(a) * 18 + 10);
    });
  }

  private lockSnap(m: string) {
    const l = this.lockMap.get(m);
    const v = this.viewOf(m);
    if (l) {
      l.c.scale.set(2.2);
      l.c.alpha = 0;
      this.tween(320, (e) => { l.c.scale.set(2.2 - 1.2 * e); l.c.alpha = Math.min(1, e * 3); }, easeBack);
    }
    if (v) v.vq += 6;
    audio.play("lock", { pan: this.panOf(m), rate: 0.95 + Math.random() * 0.1 });
  }

  private shake(m: string, delay: number) {
    const v = this.viewOf(m);
    this.tween(700, (e) => {
      this.jarBox.rotation = Math.sin(e * Math.PI * 7) * 0.16 * (1 - e);
      this.jarBox.y = JAR[1] - Math.abs(Math.sin(e * Math.PI * 7)) * 5 * (1 - e);
    }, linear, delay, () => { this.jarBox.rotation = 0; this.jarBox.y = JAR[1]; });
    setTimeout(() => {
      audio.play("shake", { pan: this.panOf(m) * 0.5 });
      if (v) { v.hop = 1; v.vr += 4; }
    }, reduced ? 0 : delay);
  }

  private keyTurn(m: string) {
    const l = this.lockMap.get(m);
    if (l) {
      l.key.visible = true;
      l.key.rotation = -1.2;
      this.tween(260, (e) => { l.key.rotation = -1.2 + 1.2 * e; }, easeOut, 0, () => {
        setTimeout(() => { l.key.visible = false; }, reduced ? 100 : 500);
      });
    }
    audio.play("key", { pan: this.panOf(m), gain: 0.55 });
  }

  // ------------------------------------------------------------ betting

  private actFx(a: Scene["acts"][number]) {
    const v = this.viewOf(a.mxid);
    if (!v) return;
    const seat = this.scene?.seats.find((s) => s.mxid === a.mxid);
    const kind = a.a as "check" | "fold" | "call" | "bet" | "raise" | "allin";
    this.say(v, this.label(kind, a.to));
    this.ripple(v.root.x, v.root.y);
    if (a.a === "fold") { audio.play("fold", { pan: this.panOf(a.mxid) }); v.vr -= 6; return; }
    if (a.a === "check") { audio.play("knock", { pan: this.panOf(a.mxid) }); v.vq += 3; return; }
    // pebbles hop from the frog toward its bet spot
    const n = a.a === "allin" ? 6 : a.a === "call" ? 2 : 4;
    for (let i = 0; i < n; i++) {
      this.flyPebble(v.root.x, v.root.y, v.root.x + v.bet.x, v.root.y + v.bet.y, i * 70, this.panOf(a.mxid), 1 + i * 0.06);
    }
    this.croak(v, seat?.color ?? 0, a.a === "allin" ? 1.4 : 1);
  }

  // ------------------------------------------------------------ the pond tells all

  private verdictFx(v: Verdict) {
    // locks pop: green for everyone, red for an offender of a failed audit
    const bad = new Set(v.kind === "void-audit" ? v.offenders : []);
    let i = 0;
    for (const [m, l] of this.lockMap) {
      const red = bad.has(m);
      const delay = reduced ? 0 : 200 + i++ * 140;
      setTimeout(() => {
        drawLock(l.g, l.color, 16, red ? "red" : "green");
        this.tween(300, (e) => l.c.scale.set(1 + 0.5 * Math.sin(e * Math.PI)), linear);
        if (red) this.tween(600, (e) => { l.c.rotation = Math.sin(e * Math.PI * 8) * 0.35 * (1 - e); }, linear);
      }, delay);
    }
    setTimeout(() => audio.play(v.kind === "ok" ? "marimba" : "bloop", { gain: 0.7 }), reduced ? 0 : 200 + i * 140);
    if (v.kind !== "ok" || !v.payout) return;
    // pebbles hop from the pot to the winners
    const total = v.payout.pots.reduce((a, p) => a + p.amount, 0);
    let k = 0;
    for (const p of v.payout.pots) {
      for (const w of p.winners) {
        const pv = this.viewOf(w);
        if (!pv) continue;
        const n = Math.min(10, 2 + Math.floor((p.shares[w] ?? 0) / 40));
        for (let j = 0; j < n; j++) this.flyPebble(POT[0], POT[1], pv.root.x, pv.root.y, 700 + k++ * 60, this.panOf(w), 1 + j * 0.05);
        const seat = this.scene?.seats.find((s) => s.mxid === w);
        setTimeout(() => { audio.play("ribbit", { pan: this.panOf(w), rate: CROAK_RATE[(seat?.color ?? 0) % 6] }); pv.hop = 1; }, reduced ? 0 : 900);
      }
    }
    if (total >= 400) setTimeout(() => this.confetti(), reduced ? 0 : 1000);
  }

  // ------------------------------------------------------------ effects

  private pop(c: Container) {
    c.scale.set(0.2);
    this.tween(300, (e) => c.scale.set(0.2 + 0.8 * e), easeBack);
  }

  private say(v: PadView, text: string) {
    v.bubble.removeChildren().forEach((c) => c.destroy({ children: true }));
    const t = new Text({ text, style: { fontFamily: "Nunito, sans-serif", fontWeight: "800", fontSize: 12, fill: PAL.ink } });
    t.anchor.set(0.5);
    const g = new Graphics();
    const w = t.width + 14, h = 22;
    g.roundRect(-w / 2, -h / 2, w, h, 10).fill(PAL.paper).stroke({ width: 2, color: PAL.ink });
    g.poly([-5, h / 2 - 1, 5, h / 2 - 1, 0, h / 2 + 6]).fill(PAL.paper);
    v.bubble.addChild(g, t);
    v.bubble.visible = true;
    v.bubbleUntil = this.now() + 1600;
    this.pop(v.bubble);
  }

  private croak(v: PadView, color: number, rate = 1) {
    v.sacUntil = this.now() + 420;
    v.vq += 4;
    audio.play("croak", { pan: this.panOf(v.mxid ?? ""), rate: CROAK_RATE[color % 6]! * rate, gain: 0.5 });
  }

  private ripple(x: number, y: number) {
    if (reduced) return;
    const p = this.world.toGlobal({ x, y });
    this.rippleList.push({ x: p.x, y: p.y, t0: this.now() });
  }

  private flyPebble(x0: number, y0: number, x1: number, y1: number, delay: number, pan: number, rate: number) {
    const g = new Graphics();
    drawPebble(g, 4.5, PEBBLES[Math.floor(Math.random() * PEBBLES.length)]!);
    g.position.set(x0, y0);
    g.visible = false;
    this.fxLayer.addChild(g);
    const lift = 30 + Math.random() * 20;
    this.tween(420, (e) => {
      g.visible = true;
      g.position.set(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e - Math.sin(e * Math.PI) * lift);
    }, easeInOut, delay, () => {
      g.destroy();
      audio.play("plink", { pan, rate: rate * (0.9 + Math.random() * 0.2), gain: 0.35 });
    });
  }

  private confetti() {
    if (reduced) return;
    const colors = [PAL.firefly, PAL.green, 0xff8fb1, 0x4fb3e8, PAL.moon];
    audio.play("cheer", { gain: 0.6 });
    // a lily blooms on the leaf
    const bloom = new Graphics();
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; bloom.ellipse(Math.cos(a) * 12, Math.sin(a) * 12, 12, 6).fill(0xffd1e3).stroke({ width: 1.4, color: PAL.ink }); }
    bloom.circle(0, 0, 7).fill(PAL.firefly).stroke({ width: 1.4, color: PAL.ink });
    bloom.position.set(190, BOARD_Y - 46);
    this.fxLayer.addChild(bloom);
    this.pop(bloom);
    this.tween(1800, (e) => { bloom.rotation = e * 0.6; bloom.alpha = e > 0.8 ? (1 - e) * 5 : 1; }, linear, 0, () => bloom.destroy());
    for (let i = 0; i < 40; i++) {
      const g = new Graphics();
      g.rect(-3, -1.5, 6, 3).fill(colors[i % colors.length]!);
      const x = 190 + (Math.random() - 0.5) * 80, y = BOARD_Y - 40;
      const vx = (Math.random() - 0.5) * 280, vy = -180 - Math.random() * 200, spin = (Math.random() - 0.5) * 12;
      this.fxLayer.addChild(g);
      this.tween(1400, (e) => {
        const tt = e * 1.4;
        g.position.set(x + vx * tt, y + vy * tt + 260 * tt * tt);
        g.rotation = spin * tt;
        g.alpha = 1 - e;
      }, linear, Math.random() * 120, () => g.destroy());
    }
  }

  private panOf(mxid: string): number {
    const v = this.viewOf(mxid);
    return v ? (v.root.x - 190) / 190 : 0;
  }

  private tween(dur: number, step: (k: number) => void, ease = easeOut, delay = 0, done?: () => void) {
    const d = reduced ? Math.min(dur, 60) : dur;
    this.tweens.push({ t0: this.now() + (reduced ? 0 : delay), dur: d, step, ease, done });
  }

  // ------------------------------------------------------------ frame

  private frame() {
    // an error here must never escape: Pixi's ticker would stop and the picture would freeze for good
    try { this.frameInner(); } catch (e) { console.warn("pond frame", e); }
  }

  private frameInner() {
    const now = this.now();
    const dt = Math.min(0.05, this.app.ticker.deltaMS / 1000);
    // tweens
    const keep: Tw[] = [];
    for (const t of this.tweens) {
      if (now < t.t0) { keep.push(t); continue; }
      const k = Math.min(1, (now - t.t0) / Math.max(1, t.dur));
      // a tween whose display object was destroyed meanwhile (cards re-dealt in a fast all-in runout) is dropped
      try {
        t.step(t.ease(k));
        if (k < 1) keep.push(t); else t.done?.();
      } catch { /* target destroyed: drop the tween */ }
    }
    this.tweens = keep;
    // frogs: springs, hops, blinks, glances, throat sacs
    const actor = this.scene?.actor ? this.viewOf(this.scene.actor) : null;
    for (const v of this.pads) {
      if (!v.frog) continue;
      // damped springs, semi-implicit Euler (impulses kick the velocities)
      v.vq += (-SQ_K * v.q - SQ_D * v.vq) * dt;
      v.q += v.vq * dt;
      v.vr += (-TL_K * v.r - TL_D * v.vr) * dt;
      v.r += v.vr * dt;
      if (reduced) { v.q = v.vq = v.r = v.vr = 0; v.hop = 0; }
      if (v.hop > 0) v.hop = Math.max(0, v.hop - dt * 2.4);
      const hopY = -Math.sin(Math.min(1, v.hop) * Math.PI) * 10;
      const sq = Math.max(-0.25, Math.min(0.25, v.q * 0.6));
      v.frog.root.scale.set(1 - sq, 1 + sq);
      v.frog.root.rotation = Math.max(-0.3, Math.min(0.3, v.r));
      v.frog.root.y = hopY;
      // blink
      if (!reduced && now > v.blinkAt) { v.blinkUntil = now + 130; v.blinkAt = now + 2500 + Math.random() * 4500; }
      v.frog.lids.visible = now < v.blinkUntil;
      // glance at the acting frog
      let lx = 0, ly = 0;
      if (actor && actor !== v) { const dx = actor.root.x - v.root.x, dy = actor.root.y - v.root.y, d = Math.hypot(dx, dy) || 1; lx = dx / d; ly = dy / d; }
      v.lookX += (lx - v.lookX) * Math.min(1, dt * 6);
      v.lookY += (ly - v.lookY) * Math.min(1, dt * 6);
      v.frog.pupils.position.set(v.lookX * FROG_R * 0.07, v.lookY * FROG_R * 0.05);
      // throat sac
      const sac = now < v.sacUntil ? Math.sin(((v.sacUntil - now) / 420) * Math.PI) : 0;
      v.frog.sac.scale.set(Math.max(0.01, sac * 1.1));
      if (v.bubble.visible && now > v.bubbleUntil) v.bubble.visible = false;
    }
    // dragonfly around the acting pad
    const s = this.scene;
    if (actor && s?.actor) {
      const hurry = s.grace !== null && this.serverNow() > s.grace;
      if (hurry !== this.dragonHurry) { this.dragonHurry = hurry; drawDragonfly(this.dragon, 16, hurry); }
      this.dragon.visible = true;
      const a = reduced ? -Math.PI / 4 : now / (hurry ? 380 : 700);
      this.dragon.position.set(actor.root.x + Math.cos(a) * (PAD_R + 12), actor.root.y + Math.sin(a) * (PAD_R + 6) - 6);
      this.dragon.rotation = reduced ? 0 : a + Math.PI;
      this.dragon.scale.y = reduced ? 1 : 0.85 + Math.abs(Math.sin(now / 40)) * 0.15;
    } else this.dragon.visible = false;
    // fireflies and ripples (idle life)
    for (const f of this.flies) {
      f.g.visible = !reduced;
      if (reduced) continue;
      f.x += f.vx + Math.sin(now / 1500 + f.ph) * 0.15;
      f.y += f.vy + Math.cos(now / 1700 + f.ph) * 0.12;
      if (f.x < -10) f.x = this.vw + 10; if (f.x > this.vw + 10) f.x = -10;
      if (f.y < -10) f.y = this.vh + 10; if (f.y > this.vh + 10) f.y = -10;
      f.g.position.set(f.x, f.y);
      f.g.alpha = 0.35 + 0.65 * Math.abs(Math.sin(now / 900 + f.ph));
    }
    this.ripples.clear();
    this.rippleList = this.rippleList.filter((r) => now - r.t0 < 900);
    for (const r of this.rippleList) {
      const e = (now - r.t0) / 900;
      for (const off of [0, 0.25]) {
        const k = Math.max(0, e - off);
        if (k <= 0) continue;
        this.ripples.ellipse(r.x, r.y + 10 * this.k, (20 + 60 * k) * this.k, (8 + 22 * k) * this.k).stroke({ width: 2, color: 0x8fc7da, alpha: (1 - k) * 0.7 });
      }
    }
  }

  /**
   * Where toasts may go (page px): below the top pad's labels and between the side pads, so a toast
   * never hides a frog, its name or its glints.
   */
  toastBand(): { top: number; left: number; width: number } {
    const [x3, y3] = SLOT[3]!;
    const top = this.world.toGlobal({ x: x3, y: y3 + PAD_R + 26 }).y;
    const l = this.world.toGlobal({ x: SLOT[2]![0] + PAD_R + 8, y: 0 }).x;
    const r = this.world.toGlobal({ x: SLOT[4]![0] - PAD_R - 8, y: 0 }).x;
    return { top, left: l, width: Math.max(0, r - l) };
  }

  /** the design-space centre of my pad in page pixels (for DOM overlays) */
  padScreen(pad: number): { x: number; y: number } {
    const [x, y] = SLOT[this.slotOfPad(pad)]!;
    const p = this.world.toGlobal({ x, y });
    return { x: p.x, y: p.y };
  }

  destroy() {
    this.dead = true;
    this.ro?.disconnect();
    try { this.app.destroy(true, { children: true }); } catch { /* not initialised */ }
  }
}
