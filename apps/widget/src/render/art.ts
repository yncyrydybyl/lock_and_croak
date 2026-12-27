/**
 * Everything on the pond, drawn in code (PixiJS v8 Graphics): frogs, padlocks, the glass jar, cards
 * with drawn suits, pebbles, lily pads, the dragonfly, the moon. No image files.
 * One ink weight for outlines (INK_W), one for details (DET_W), scaled with the design unit.
 */
import { Container, Graphics, Text } from "pixi.js";
import { rankOf, suitOf, type Card } from "@lockcroak/sim";

export const PAL = {
  water: 0x1f3b4d,
  waterDeep: 0x152a38,
  moon: 0xfff3c4,
  lily: 0x7cc576,
  pad: 0x4e9a52,
  ink: 0x1d2230,
  paper: 0xfffaf0,
  firefly: 0xffe46b,
  green: 0x58d68d,
  red: 0xff6b6b,
  hearts: 0xe0475b,
  spades: 0x1d2230,
  diamonds4: 0x3d7be0,
  clubs4: 0x2f9e5b,
  orange: 0xff9f43,
  glass: 0xbfe7f2,
};

/** the six frogs: body, belly, mark colour; each has one bold mark for colour-blind players */
export const FROGS = [
  { body: 0x7cc576, belly: 0xe8f7c8, mark: 0x3f8a43, kind: "spots" },   // Pip
  { body: 0x4fb3e8, belly: 0xd7f0fb, mark: 0x1f6f9e, kind: "stripes" }, // Bo
  { body: 0x9a8be0, belly: 0xebe6ff, mark: 0x5a49a8, kind: "star" },    // Moss
  { body: 0xff8fb1, belly: 0xffe3ec, mark: 0xc94f78, kind: "heart" },   // Lulu
  { body: 0xffc247, belly: 0xfff1c7, mark: 0xc98a12, kind: "ring" },    // Fennel
  { body: 0xff7a59, belly: 0xffe0d6, mark: 0xb8432a, kind: "zigzag" },  // Dot
] as const;
export const frogHex = (c: number) => "#" + (FROGS[c % 6]!.body).toString(16).padStart(6, "0");

export const INK_W = 2.6;
export const DET_W = 1.6;
const ink = (w = INK_W) => ({ width: w, color: PAL.ink, join: "round" as const, cap: "round" as const });

// ---------------------------------------------------------------- suits

export function suitColor(s: number, four: boolean): number {
  if (s === 2) return PAL.hearts;
  if (s === 1) return four ? PAL.diamonds4 : PAL.hearts;
  if (s === 0) return four ? PAL.clubs4 : PAL.spades;
  return PAL.spades;
}

/** a suit symbol centred at (x, y), `r` = half size. suits: 0 clubs, 1 diamonds, 2 hearts, 3 spades */
export function drawSuit(g: Graphics, s: number, x: number, y: number, r: number, color: number) {
  switch (s) {
    case 1:
      g.poly([x, y - r, x + r * 0.72, y, x, y + r, x - r * 0.72, y]).fill(color);
      break;
    case 2:
      g.moveTo(x, y + r * 0.9)
        .bezierCurveTo(x - r * 1.25, y + r * 0.05, x - r * 0.95, y - r * 1.05, x, y - r * 0.4)
        .bezierCurveTo(x + r * 0.95, y - r * 1.05, x + r * 1.25, y + r * 0.05, x, y + r * 0.9)
        .closePath().fill(color);
      break;
    case 3:
      g.moveTo(x, y - r)
        .bezierCurveTo(x + r * 1.3, y - r * 0.05, x + r * 0.9, y + r * 0.85, x, y + r * 0.35)
        .bezierCurveTo(x - r * 0.9, y + r * 0.85, x - r * 1.3, y - r * 0.05, x, y - r)
        .closePath().fill(color);
      g.poly([x, y + r * 0.2, x + r * 0.35, y + r, x - r * 0.35, y + r]).fill(color);
      break;
    default:
      g.circle(x, y - r * 0.45, r * 0.42).fill(color);
      g.circle(x - r * 0.48, y + r * 0.12, r * 0.42).fill(color);
      g.circle(x + r * 0.48, y + r * 0.12, r * 0.42).fill(color);
      g.poly([x, y, x + r * 0.32, y + r, x - r * 0.32, y + r]).fill(color);
  }
}

const RANK_LABEL = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];

/** a card (face or back) of width w, centred on its own origin */
export function makeCard(w: number, card: Card | null, four: boolean): Container {
  const c = new Container();
  const h = w * 1.4;
  const g = new Graphics();
  const r = w * 0.14;
  g.roundRect(-w / 2 + 1, -h / 2 + 2.5, w, h, r).fill({ color: PAL.ink, alpha: 0.25 });
  if (card === null) {
    g.roundRect(-w / 2, -h / 2, w, h, r).fill(0x3f8f57).stroke(ink(Math.max(1.4, w * 0.045)));
    g.roundRect(-w / 2 + w * 0.12, -h / 2 + w * 0.12, w * 0.76, h - w * 0.24, r * 0.6).stroke({ width: Math.max(1, w * 0.03), color: 0xbfe8a8 });
    // a little lily on the back
    const lr = w * 0.2;
    g.circle(0, 0, lr).fill(PAL.lily).stroke({ width: Math.max(1, w * 0.03), color: PAL.ink });
    g.poly([0, 0, lr * 0.9, -lr * 0.5, lr * 0.9, lr * 0.2]).fill(0x3f8f57);
    c.addChild(g);
    return c;
  }
  const s = suitOf(card), rk = rankOf(card);
  const col = suitColor(s, four);
  g.roundRect(-w / 2, -h / 2, w, h, r).fill(PAL.paper).stroke(ink(Math.max(1.4, w * 0.045)));
  drawSuit(g, s, 0, h * 0.13, w * 0.24, col);
  drawSuit(g, s, w * 0.3, -h * 0.32, w * 0.09, col);
  c.addChild(g);
  const t = new Text({ text: RANK_LABEL[rk]!, style: { fontFamily: "Fredoka, Nunito, sans-serif", fontWeight: "600", fontSize: Math.round(w * (rk === 8 ? 0.4 : 0.46)), fill: col } });
  t.anchor.set(0.5);
  t.position.set(-w * 0.18, -h * 0.26);
  c.addChild(t);
  return c;
}

// ---------------------------------------------------------------- padlock

export function drawLock(g: Graphics, color: number, s: number, state: "on" | "green" | "red" | "open" = "on") {
  g.clear();
  const body = state === "green" ? PAL.green : state === "red" ? PAL.red : color;
  const lift = state === "open" ? -s * 0.35 : 0;
  // shackle
  g.moveTo(-s * 0.32, -s * 0.05).lineTo(-s * 0.32, -s * 0.38 + lift).arc(0, -s * 0.38 + lift, s * 0.32, Math.PI, 0).lineTo(s * 0.32, state === "open" ? -s * 0.3 + lift : -s * 0.05)
    .stroke({ width: s * 0.16, color: PAL.ink, cap: "round" });
  g.moveTo(-s * 0.32, -s * 0.05).lineTo(-s * 0.32, -s * 0.38 + lift).arc(0, -s * 0.38 + lift, s * 0.32, Math.PI, 0).lineTo(s * 0.32, state === "open" ? -s * 0.3 + lift : -s * 0.05)
    .stroke({ width: s * 0.08, color: 0xd9dde6, cap: "round" });
  g.roundRect(-s * 0.5, -s * 0.12, s, s * 0.78, s * 0.16).fill(body).stroke(ink(Math.max(1.2, s * 0.08)));
  if (state === "green") {
    g.moveTo(-s * 0.2, s * 0.26).lineTo(-s * 0.04, s * 0.42).lineTo(s * 0.24, s * 0.1).stroke({ width: s * 0.11, color: PAL.ink, cap: "round", join: "round" });
  } else if (state === "red") {
    g.moveTo(-s * 0.17, s * 0.1).lineTo(s * 0.17, s * 0.44).moveTo(s * 0.17, s * 0.1).lineTo(-s * 0.17, s * 0.44).stroke({ width: s * 0.1, color: PAL.ink, cap: "round" });
  } else {
    g.circle(0, s * 0.2, s * 0.09).fill(PAL.ink);
    g.poly([-s * 0.05, s * 0.22, s * 0.05, s * 0.22, s * 0.03, s * 0.42, -s * 0.03, s * 0.42]).fill(PAL.ink);
  }
}

// ---------------------------------------------------------------- jar

export function drawJar(g: Graphics, s: number) {
  g.clear();
  const w = s, h = s * 1.15;
  g.ellipse(0, h * 0.52, w * 0.5, h * 0.07).fill({ color: PAL.ink, alpha: 0.25 });
  g.roundRect(-w / 2, -h / 2 + h * 0.12, w, h * 0.88, w * 0.26).fill({ color: PAL.glass, alpha: 0.35 }).stroke(ink());
  // lid
  g.roundRect(-w * 0.42, -h / 2 - h * 0.02, w * 0.84, h * 0.17, w * 0.06).fill(0xc9a35a).stroke(ink());
  for (let i = 1; i < 6; i++) g.moveTo(-w * 0.42 + (w * 0.84 * i) / 6, -h / 2 + h * 0.01).lineTo(-w * 0.42 + (w * 0.84 * i) / 6, -h / 2 + h * 0.12).stroke({ width: DET_W * 0.8, color: 0x8e6d2f });
  // shine
  g.moveTo(-w * 0.32, -h * 0.18).quadraticCurveTo(-w * 0.36, h * 0.1, -w * 0.26, h * 0.3).stroke({ width: w * 0.06, color: 0xffffff, alpha: 0.55, cap: "round" });
}

/** the cards inside the jar: a stack of little backs */
export function drawJarCards(g: Graphics, s: number, n: number) {
  g.clear();
  const k = Math.min(7, Math.ceil(n / 8));
  for (let i = 0; i < k; i++) {
    const x = (i - (k - 1) / 2) * s * 0.07, y = s * 0.28 - i * s * 0.035;
    g.roundRect(x - s * 0.22, y - s * 0.12, s * 0.44, s * 0.3, s * 0.05).fill(0x3f8f57).stroke({ width: DET_W, color: PAL.ink });
  }
}

// ---------------------------------------------------------------- lily pad, pebbles, ripples

export function drawPad(g: Graphics, r: number, lit: boolean, free: boolean) {
  g.clear();
  g.ellipse(2, 4, r, r * 0.86).fill({ color: PAL.ink, alpha: 0.28 });
  const notch = 0.42;
  g.moveTo(0, 0).arc(0, 0, r, -Math.PI / 2 + notch / 2, Math.PI * 1.5 - notch / 2).closePath()
    .fill(free ? 0x3e7d45 : lit ? PAL.lily : PAL.pad).stroke(ink());
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + notch + (i * (Math.PI * 2 - notch * 2)) / 4;
    g.moveTo(0, 0).lineTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8).stroke({ width: DET_W * 0.8, color: 0x2f6d35, alpha: 0.6 });
  }
}

export const PEBBLES = [0xe9f3ff, 0xc6e3ff, 0xffe3a3, 0xd7c6ff, 0xb8f0d0];
export function drawPebble(g: Graphics, r: number, color: number) {
  g.clear();
  g.ellipse(0, r * 0.25, r, r * 0.72).fill({ color: PAL.ink, alpha: 0.3 });
  g.ellipse(0, 0, r, r * 0.72).fill(color).stroke({ width: Math.max(1, r * 0.28), color: PAL.ink });
  g.ellipse(-r * 0.3, -r * 0.22, r * 0.28, r * 0.16).fill({ color: 0xffffff, alpha: 0.8 });
}

/** a puddle of pebbles (a pot) */
export function drawPuddle(g: Graphics, r: number, amount: number) {
  g.clear();
  if (amount <= 0) return;
  g.ellipse(0, 0, r * 1.5, r * 0.62).fill({ color: 0x2a5368, alpha: 0.9 }).stroke({ width: DET_W, color: 0x8fc7da, alpha: 0.7 });
  const n = Math.min(14, 3 + Math.floor(Math.log2(1 + amount / 10)));
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, d = Math.sqrt(i / n) * r * 0.95;
    const x = Math.cos(a) * d * 1.3, y = Math.sin(a) * d * 0.45;
    const pr = r * 0.2;
    g.ellipse(x, y, pr, pr * 0.72).fill(PEBBLES[i % PEBBLES.length]!).stroke({ width: 1.2, color: PAL.ink });
  }
}

// ---------------------------------------------------------------- frog

export interface FrogParts {
  root: Container;
  body: Graphics;
  sac: Graphics;
  eyes: Container;
  whites: Graphics;
  pupils: Graphics;
  lids: Graphics;
  mouth: Graphics;
  hat: Graphics;
}

/** a frog of radius r (body), facing the viewer */
export function makeFrog(color: number, hat: number, r: number): FrogParts {
  const f = FROGS[color % 6]!;
  const root = new Container();
  const body = new Graphics();
  // legs
  body.ellipse(-r * 0.78, r * 0.62, r * 0.42, r * 0.24).fill(f.body).stroke(ink());
  body.ellipse(r * 0.78, r * 0.62, r * 0.42, r * 0.24).fill(f.body).stroke(ink());
  body.ellipse(0, r * 0.18, r, r * 0.82).fill(f.body).stroke(ink());
  body.ellipse(0, r * 0.4, r * 0.62, r * 0.46).fill(f.belly);
  // the mark
  const m = f.mark;
  switch (f.kind) {
    case "spots": body.circle(-r * 0.55, -r * 0.05, r * 0.13).fill(m); body.circle(r * 0.6, r * 0.12, r * 0.1).fill(m); body.circle(r * 0.45, -r * 0.22, r * 0.07).fill(m); break;
    case "stripes": for (const x of [-0.62, 0.62]) body.moveTo(r * x, -r * 0.25).quadraticCurveTo(r * x * 1.15, r * 0.15, r * x, r * 0.5).stroke({ width: r * 0.12, color: m, cap: "round" }); break;
    case "star": { const pts: number[] = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, d = i % 2 ? r * 0.08 : r * 0.2; pts.push(r * 0.58 + Math.cos(a) * d, r * 0.05 + Math.sin(a) * d); } body.poly(pts).fill(m); break; }
    case "heart": drawSuit(body, 2, -r * 0.58, r * 0.08, r * 0.17, m); break;
    case "ring": body.circle(r * 0.58, r * 0.05, r * 0.15).stroke({ width: r * 0.08, color: m }); break;
    default: body.moveTo(-r * 0.75, r * 0.05).lineTo(-r * 0.6, -r * 0.1).lineTo(-r * 0.45, r * 0.05).lineTo(-r * 0.3, -r * 0.1).stroke({ width: r * 0.08, color: m, cap: "round", join: "round" });
  }
  const sac = new Graphics();
  sac.ellipse(0, 0, r * 0.4, r * 0.3).fill({ color: f.belly }).stroke({ width: DET_W, color: PAL.ink });
  sac.position.set(0, r * 0.42);
  sac.scale.set(0.01);
  const mouth = new Graphics();
  mouth.moveTo(-r * 0.32, r * 0.12).quadraticCurveTo(0, r * 0.32, r * 0.32, r * 0.12).stroke({ width: DET_W * 1.2, color: PAL.ink, cap: "round" });
  // eyes on top of the head
  const eyes = new Container();
  const whites = new Graphics();
  for (const x of [-0.42, 0.42]) {
    whites.circle(r * x, -r * 0.55, r * 0.3).fill(f.body).stroke(ink());
    whites.circle(r * x, -r * 0.55, r * 0.2).fill(0xffffff);
  }
  const pupils = new Graphics();
  for (const x of [-0.42, 0.42]) {
    pupils.circle(r * x, -r * 0.53, r * 0.11).fill(PAL.ink);
    pupils.circle(r * x - r * 0.04, -r * 0.58, r * 0.04).fill(0xffffff);
  }
  const lids = new Graphics();
  for (const x of [-0.42, 0.42]) lids.ellipse(r * x, -r * 0.55, r * 0.27, r * 0.24).fill(f.body).stroke({ width: DET_W, color: PAL.ink });
  lids.visible = false;
  eyes.addChild(whites, pupils, lids);
  const hatG = new Graphics();
  drawHat(hatG, hat, r);
  root.addChild(body, sac, mouth, eyes, hatG);
  return { root, body, sac, eyes, whites, pupils, lids, mouth, hat: hatG };
}

export function drawHat(g: Graphics, hat: number, r: number) {
  g.clear();
  const y = -r * 0.82;
  switch (hat) {
    case 1: // lily bud
      g.ellipse(0, y - r * 0.12, r * 0.18, r * 0.3).fill(0xffb3d1).stroke(ink(DET_W));
      g.ellipse(-r * 0.14, y - r * 0.02, r * 0.12, r * 0.22).fill(0xff8fbd).stroke(ink(DET_W));
      g.ellipse(r * 0.14, y - r * 0.02, r * 0.12, r * 0.22).fill(0xff8fbd).stroke(ink(DET_W));
      break;
    case 2: // acorn cap
      g.arc(0, y + r * 0.05, r * 0.34, Math.PI, 0).closePath().fill(0x9a6a3a).stroke(ink(DET_W));
      g.moveTo(0, y - r * 0.29).lineTo(r * 0.05, y - r * 0.42).stroke({ width: DET_W * 1.4, color: PAL.ink, cap: "round" });
      break;
    case 3: // reed crown
      g.poly([-r * 0.36, y + r * 0.08, -r * 0.3, y - r * 0.28, -r * 0.14, y - r * 0.04, 0, y - r * 0.36, r * 0.14, y - r * 0.04, r * 0.3, y - r * 0.28, r * 0.36, y + r * 0.08]).fill(0xe8c95a).stroke(ink(DET_W));
      break;
    case 4: // beanie
      g.arc(0, y + r * 0.1, r * 0.4, Math.PI, 0).closePath().fill(0xe0475b).stroke(ink(DET_W));
      g.circle(0, y - r * 0.32, r * 0.1).fill(0xffffff).stroke(ink(DET_W));
      break;
    case 5: // flower
      for (let i = 0; i < 5; i++) { const a = (i * Math.PI * 2) / 5; g.circle(r * 0.28 + Math.cos(a) * r * 0.12, y + Math.sin(a) * r * 0.12, r * 0.1).fill(0xffffff).stroke(ink(DET_W * 0.8)); }
      g.circle(r * 0.28, y, r * 0.08).fill(PAL.firefly);
      break;
    case 6: // headphones
      g.arc(0, y + r * 0.3, r * 0.62, Math.PI * 1.05, Math.PI * 1.95).stroke({ width: r * 0.1, color: PAL.ink, cap: "round" });
      g.roundRect(-r * 0.74, y + r * 0.18, r * 0.2, r * 0.34, r * 0.08).fill(0x4fb3e8).stroke(ink(DET_W));
      g.roundRect(r * 0.54, y + r * 0.18, r * 0.2, r * 0.34, r * 0.08).fill(0x4fb3e8).stroke(ink(DET_W));
      break;
  }
}

// ---------------------------------------------------------------- dragonfly, moon, firefly, button

export function drawDragonfly(g: Graphics, s: number, hurry: boolean) {
  g.clear();
  const body = hurry ? PAL.orange : 0x4fd1c5;
  g.ellipse(-s * 0.35, -s * 0.18, s * 0.42, s * 0.14).fill({ color: 0xffffff, alpha: 0.7 }).stroke({ width: 1.2, color: PAL.ink });
  g.ellipse(s * 0.35, -s * 0.18, s * 0.42, s * 0.14).fill({ color: 0xffffff, alpha: 0.7 }).stroke({ width: 1.2, color: PAL.ink });
  g.ellipse(-s * 0.3, s * 0.05, s * 0.34, s * 0.11).fill({ color: 0xffffff, alpha: 0.6 }).stroke({ width: 1.2, color: PAL.ink });
  g.ellipse(s * 0.3, s * 0.05, s * 0.34, s * 0.11).fill({ color: 0xffffff, alpha: 0.6 }).stroke({ width: 1.2, color: PAL.ink });
  g.roundRect(-s * 0.07, -s * 0.3, s * 0.14, s * 0.9, s * 0.07).fill(body).stroke({ width: 1.4, color: PAL.ink });
  g.circle(0, -s * 0.36, s * 0.13).fill(body).stroke({ width: 1.4, color: PAL.ink });
}

export function drawMoon(g: Graphics, r: number) {
  g.clear();
  g.circle(0, 0, r * 1.9).fill({ color: PAL.moon, alpha: 0.06 });
  g.circle(0, 0, r * 1.35).fill({ color: PAL.moon, alpha: 0.1 });
  g.circle(0, 0, r).fill(PAL.moon);
  g.circle(-r * 0.3, -r * 0.15, r * 0.16).fill({ color: 0xe8d9a0, alpha: 0.8 });
  g.circle(r * 0.28, r * 0.3, r * 0.11).fill({ color: 0xe8d9a0, alpha: 0.8 });
}

export function drawButtonChip(g: Graphics, r: number) {
  g.clear();
  g.circle(0, 0, r).fill(PAL.paper).stroke(ink(DET_W));
  g.circle(0, 0, r * 0.55).fill(PAL.moon).stroke({ width: 1, color: PAL.ink });
}

export function drawKeyGlint(g: Graphics, s: number) {
  g.clear();
  g.circle(-s * 0.25, 0, s * 0.22).stroke({ width: s * 0.1, color: 0xe8c95a });
  g.moveTo(-s * 0.03, 0).lineTo(s * 0.45, 0).moveTo(s * 0.3, 0).lineTo(s * 0.3, s * 0.15).moveTo(s * 0.42, 0).lineTo(s * 0.42, s * 0.12)
    .stroke({ width: s * 0.1, color: 0xe8c95a, cap: "round" });
}
