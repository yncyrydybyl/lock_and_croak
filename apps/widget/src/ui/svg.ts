/**
 * Small SVG pictures for the DOM parts (menus, explainer, board): drawn in code like the Pixi art,
 * same palette, same ink. No image files.
 */
import { FROGS } from "../render/art";

const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
const INK = "#1d2230";

export function frogSvg(color: number, size = 44, mood: "happy" | "smug" | "sleepy" = "happy"): string {
  const f = FROGS[color % 6]!;
  const b = hex(f.body), be = hex(f.belly), m = hex(f.mark);
  const mouth = mood === "smug" ? `<path d="M38 60q8 5 18-2" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
    : `<path d="M36 58q14 12 28 0" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
  const lids = mood === "sleepy" ? `<path d="M23 34h14M63 34h14" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>` : `<circle cx="31" cy="35" r="4.5" fill="${INK}"/><circle cx="69" cy="35" r="4.5" fill="${INK}"/><circle cx="29.5" cy="33" r="1.5" fill="#fff"/><circle cx="67.5" cy="33" r="1.5" fill="#fff"/>`;
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">
    <ellipse cx="50" cy="94" rx="34" ry="5" fill="${INK}" opacity=".2"/>
    <ellipse cx="20" cy="84" rx="15" ry="8" fill="${b}" stroke="${INK}" stroke-width="3.5"/><ellipse cx="80" cy="84" rx="15" ry="8" fill="${b}" stroke="${INK}" stroke-width="3.5"/>
    <ellipse cx="50" cy="62" rx="38" ry="30" fill="${b}" stroke="${INK}" stroke-width="3.5"/>
    <ellipse cx="50" cy="72" rx="23" ry="16" fill="${be}"/>
    <circle cx="27" cy="60" r="4" fill="${m}"/><circle cx="74" cy="66" r="3" fill="${m}"/>
    <circle cx="31" cy="35" r="12" fill="${b}" stroke="${INK}" stroke-width="3.5"/><circle cx="69" cy="35" r="12" fill="${b}" stroke="${INK}" stroke-width="3.5"/>
    <circle cx="31" cy="35" r="8" fill="#fff"/><circle cx="69" cy="35" r="8" fill="#fff"/>${lids}${mouth}</svg>`;
}

export function lockSvg(color: string, size = 34, state: "on" | "green" | "red" = "on"): string {
  const body = state === "green" ? "#58d68d" : state === "red" ? "#ff6b6b" : color;
  const mark = state === "green" ? `<path d="M40 64l8 8 14-16" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
    : state === "red" ? `<path d="M42 56l16 16M58 56L42 72" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>` : `<circle cx="50" cy="60" r="5" fill="${INK}"/><path d="M48 62h4l1 9h-6z" fill="${INK}"/>`;
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true"><path d="M34 46V32a16 16 0 0 1 32 0v14" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><path d="M34 46V32a16 16 0 0 1 32 0v14" fill="none" stroke="#d9dde6" stroke-width="4" stroke-linecap="round"/><rect x="24" y="44" width="52" height="40" rx="9" fill="${body}" stroke="${INK}" stroke-width="4"/>${mark}</svg>`;
}

export function starSvg(on: boolean, size = 22): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z" fill="${on ? "#ffe46b" : "#3a5566"}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

export function pebbleSvg(size = 18): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><ellipse cx="12" cy="15" rx="9" ry="6" fill="${INK}" opacity=".3"/><ellipse cx="12" cy="12" rx="9" ry="6.5" fill="#c6e3ff" stroke="${INK}" stroke-width="2"/><ellipse cx="9" cy="10" rx="3" ry="1.6" fill="#fff"/></svg>`;
}

const PANEL_BG = `<rect width="200" height="120" rx="14" fill="#1f3b4d"/><circle cx="172" cy="22" r="11" fill="#fff3c4"/><ellipse cx="100" cy="112" rx="90" ry="10" fill="#2a5368"/>`;
const jar = (x: number, y: number, rot = 0) => `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="-22" y="-24" width="44" height="52" rx="12" fill="#bfe7f2" fill-opacity=".35" stroke="${INK}" stroke-width="3"/><rect x="-19" y="-32" width="38" height="10" rx="3" fill="#c9a35a" stroke="${INK}" stroke-width="3"/><rect x="-10" y="4" width="20" height="14" rx="3" fill="#3f8f57" stroke="${INK}" stroke-width="2"/><rect x="-7" y="0" width="20" height="14" rx="3" fill="#3f8f57" stroke="${INK}" stroke-width="2"/></g>`;
const miniLock = (x: number, y: number, c: string, s = 0.32) => `<g transform="translate(${x - 50 * s} ${y - 58 * s}) scale(${s})"><path d="M34 46V32a16 16 0 0 1 32 0v14" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><rect x="24" y="44" width="52" height="40" rx="9" fill="${c}" stroke="${INK}" stroke-width="5"/></g>`;
const frogAt = (x: number, y: number, c: number, s = 0.5) => `<g transform="translate(${x - 50 * s} ${y - 50 * s}) scale(${s})">${frogSvg(c, 100).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "")}</g>`;
const COLS = ["#7cc576", "#4fb3e8", "#9a8be0", "#ff8fb1"];

/** the four explainer panels: lock, shake, turn keys, the pond tells all */
export function explainerSvg(n: 1 | 2 | 3 | 4): string {
  let inner = PANEL_BG;
  if (n === 1) {
    inner += jar(100, 64) + miniLock(78, 78, COLS[0]!) + miniLock(122, 78, COLS[1]!) + frogAt(34, 82, 0) + frogAt(166, 82, 1);
    inner += `<path d="M52 70q10-8 18-2" fill="none" stroke="#ffe46b" stroke-width="3" stroke-dasharray="4 4"/>`;
  } else if (n === 2) {
    inner += jar(100, 62, -14) + miniLock(80, 76, COLS[0]!) + miniLock(120, 74, COLS[1]!) + miniLock(100, 84, COLS[2]!);
    inner += `<path d="M58 40q-8 10 0 20M142 40q8 10 0 20M52 34q-12 16 0 32M148 34q12 16 0 32" fill="none" stroke="#fff3c4" stroke-width="3" stroke-linecap="round"/>` + frogAt(166, 86, 2, 0.42);
  } else if (n === 3) {
    inner += `<g transform="translate(100 66)"><rect x="-17" y="-24" width="34" height="48" rx="6" fill="#fffaf0" stroke="${INK}" stroke-width="3"/><path d="M0 12c-12-8-10-18-3-18 2 0 3 2 3 3 0-1 1-3 3-3 7 0 9 10-3 18z" fill="#e0475b"/></g>`;
    [[48, 40], [152, 40], [48, 92], [152, 92]].forEach(([x, y], i) => {
      inner += `<g transform="translate(${x} ${y}) rotate(${i % 2 ? 20 : -20})"><circle cx="-8" cy="0" r="7" fill="none" stroke="#e8c95a" stroke-width="4"/><path d="M-1 0h18M11 0v6M16 0v5" stroke="#e8c95a" stroke-width="4" stroke-linecap="round"/></g>`;
    });
  } else {
    inner += jar(100, 62) + `<g>${lockSvg("#58d68d", 30, "green").replace("<svg", '<svg x="56" y="62"')}${lockSvg("#58d68d", 30, "green").replace("<svg", '<svg x="86" y="72"')}${lockSvg("#ff6b6b", 30, "red").replace("<svg", '<svg x="116" y="62"')}</g>`;
    inner += frogAt(34, 82, 3) + frogAt(166, 82, 5);
    inner += `<g fill="#ffe46b">${[[60, 22], [140, 26], [100, 14], [30, 40], [172, 52]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.5"/>`).join("")}</g>`;
  }
  return `<svg viewBox="0 0 200 120" class="ex-pic" aria-hidden="true">${inner}</svg>`;
}

/** card as text with a coloured suit, for the DOM (audit sheet, gallery) */
export function cardHtml(c: number, four: boolean): string {
  const r = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"][c % 13]!;
  const s = Math.floor(c / 13);
  const sym = ["♣", "♦", "♥", "♠"][s]!;
  const col = s === 2 ? "#e0475b" : s === 1 ? (four ? "#3d7be0" : "#e0475b") : s === 0 ? (four ? "#2f9e5b" : INK) : INK;
  return `<span class="mini-card" style="color:${col}">${r}${sym}</span>`;
}
