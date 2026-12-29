/**
 * Screens and HUD (DOM over the Pixi pond): home, the table (room or practice pond), sheets
 * (explainer, practice ponds, pond board + Bluff Gallery, my frog, audit details, settings) and
 * toasts. Phone first: a top bar, the pond, and a thumb panel at the bottom (landscape >= 5/4: the
 * panel goes right). Every visible string goes through t().
 */
import {
  type Action, type Legal, type Verdict, POND_BOTS, POND_HANDS, PONDS, START_STACK, MEDALS,
  canRefill, duty, eligible, banned, evaluate, highestOpen, marcadeProgress, medalsFromPractice, missing, pondOpen, predictHand,
  unlocks, xpForLevel, levelOf,
} from "@lockcroak/sim";
import { audio } from "../audio/engine";
import { getLang, handName, handPhrase, onLang, setLang, t, tk, type Key } from "../i18n";
import { glassJar, type Jar } from "../jar";
import { POWER, FROG, powerSendCap } from "../net/capabilities";
import { reportMedal, reportProgress } from "../net/marcade";
import { canOpenState, openStateFor } from "../net/power";
import type { Room } from "../net/room";
import { loadPractice, PracticeGame, recordResult, savePractice, type PondResult } from "../practice";
import type { Proto } from "../proto";
import { PondView, isReduced } from "../render/pond";
import { buildScene } from "../render/scene";
import type { Store } from "../state";
import { Fullscreen } from "./fullscreen";
import { cardHtml, explainerSvg, frogSvg, lockSvg, pebbleSvg, starSvg } from "./svg";
import { frogHex } from "../render/art";
import { verdictLine, waitingLine } from "./words";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const ICON_EXPAND = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_COLLAPSE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

export interface AppDeps { room: Room; store: Store; proto: Proto; jar: Jar; serverNow: () => number }

export class App {
  private ui: HTMLElement;
  private pond: PondView;
  private fs: Fullscreen;
  private screen: "home" | "table" = "home";
  private practice: PracticeGame | null = null;
  private practiceOff: (() => void) | null = null;
  private four = ls.get("lockcroak.deck4") === "1";
  private raf = 0;
  private raiseOpen = false;
  private raiseTo = 0;
  private actHtml = "";
  private hurried = "";
  private shownVerdict = "";
  private level: number;
  private ro: ResizeObserver;
  /** practice ponds use the glass jar: bot keys live on this device anyway, and it keeps the bots quick */
  private practiceJar = glassJar();

  constructor(private d: AppDeps) {
    this.ui = document.getElementById("ui")!;
    this.pond = new PondView(document.getElementById("game")!, { onPad: (p) => this.tapPad(p) });
    this.pond.setServerClock(d.serverNow);
    this.pond.setLabels((k, n) => k === "check" ? t("check") + "!" : k === "fold" ? t("fold") : k === "allin" ? t("allin") + "!" : k === "call" ? t("call", { n: "" }).trim() : k === "bet" ? t("bet", { n: n ?? "" }) : t("raise", { n: n ?? "" }));
    this.fs = new Fullscreen(d.room);
    this.fs.onChange(() => this.updateFs());
    this.level = d.store.frog.level;
    d.store.on((why) => this.onStore(d.store, why));
    onLang(() => { this.screen === "home" ? this.home() : this.table(); });
    document.addEventListener("keydown", (e) => {
      if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey && !this.ui.querySelector(".modal-wrap") && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        void this.toggleFs();
      }
    });
    // every gesture resumes audio (browsers suspend it)
    document.addEventListener("pointerdown", () => { if (this.screen === "table") audio.unlock(); }, { passive: true });
    this.ro = new ResizeObserver(() => this.fit());
    this.ro.observe(this.ui);
    window.setInterval(() => { if (this.screen === "table") this.renderSoon(); }, 1000);
  }

  // ------------------------------------------------------------ the active table (room or practice)

  private get S(): Store { return this.practice?.store ?? this.d.store; }
  private get P(): Proto { return this.practice?.proto ?? this.d.proto; }
  private now() { return this.practice ? this.practice.room.ts : this.d.serverNow(); }

  private onStore(s: Store, why: string) {
    if (s === this.d.store && why === "medal") {
      for (const m of s.takeMedalNews()) {
        reportMedal(this.d.room, m.id, getLang());
        const def = MEDALS.find((x) => x.id === m.id);
        if (def) this.toast(`${def.icon} ${t("medal", { name: getLang() === "de" ? def.de : def.en })}`);
      }
    }
    if (s === this.d.store && s.frog.level > this.level) {
      this.level = s.frog.level;
      this.toast(`⭐ ${t("levelUp", { n: this.level })}`);
    }
    if (s === this.d.store && why === "error") this.toast(t("sendFailed"));
    if (s === this.S && (why === "verdict")) this.announce(s);
    if (this.screen === "table" && s === this.S) this.renderSoon();
    if (this.screen === "home" && why === "frogs") this.homeSoon();
    if (s === this.d.store && this.screen === "home" && !this.practice) this.homeSeatChanged();
    if (s === this.d.store && this.screen === "home" && !this.practice) this.resumeIfSeated();
  }

  // ------------------------------------------------------------ chrome

  private iconBtns() {
    return `<button class="icon-btn" data-act="lang" aria-label="${t("language")}">${getLang().toUpperCase()}</button>
      <button class="icon-btn" data-act="mute" aria-label="${t("sound")}" aria-pressed="${!audio.muted}">${audio.muted ? "🔇" : "🔊"}</button>
      ${this.fsButton()}`;
  }
  private fsLabel() {
    const on = this.fs.isOn(), m = this.fs.mode();
    if (m === "native") return t(on ? "fs.exit" : "fs.enter");
    if (m === "layout") return t(on ? "fs.unmax" : "fs.max");
    return t("fs.how");
  }
  private fsButton() {
    const on = this.fs.isOn();
    return `<button class="icon-btn fs-btn${on ? " on" : ""}" data-act="fs" aria-label="${this.fsLabel()}" title="${this.fsLabel()} (F)" aria-pressed="${on}">${on ? ICON_COLLAPSE : ICON_EXPAND}</button>`;
  }
  private updateFs() {
    const on = this.fs.isOn(), label = this.fsLabel();
    this.ui.querySelectorAll<HTMLElement>(".fs-btn").forEach((b) => {
      b.classList.toggle("on", on);
      b.innerHTML = on ? ICON_COLLAPSE : ICON_EXPAND;
      b.setAttribute("aria-label", label);
      b.title = `${label} (F)`;
    });
  }
  private async toggleFs() {
    const m = this.fs.mode();
    if (m === "native") { const r = await this.fs.toggleNative(); if (!r.ok) this.fsTip(); return; }
    if (m === "layout") {
      if (!this.fs.isOn() && !(await this.confirm(t("fs.askLayout")))) return;
      const r = await this.fs.toggleLayout();
      if (!r.ok) r.reason === "forbidden" ? this.toast(t("fs.forbidden")) : this.fsTip();
      return;
    }
    this.fsTip();
  }
  private fsTip() {
    this.sheet(`<h2>${t("fs.how")}</h2><p>${t(this.fs.host === "element" ? "fs.tipElement" : "fs.tipOther")}</p>`);
  }

  /** shared clicks: language, mute, full screen */
  private chrome(e: HTMLElement): boolean {
    const a = e.dataset.act;
    if (a === "lang") { audio.play("tap"); setLang(getLang() === "en" ? "de" : "en"); return true; }
    if (a === "mute") {
      audio.setMuted(!audio.muted);
      if (!audio.muted) { audio.unlock(); audio.play("tap"); }
      e.innerHTML = audio.muted ? "🔇" : "🔊";
      e.setAttribute("aria-pressed", String(!audio.muted));
      return true;
    }
    if (a === "fs") { void this.toggleFs(); return true; }
    return false;
  }

  // ------------------------------------------------------------ home

  private homeTimer = 0;
  /** re-draw home soon; while a sheet (rules, my frog…) is open, wait until it closes */
  private homeSoon() {
    if (this.homeTimer) return;
    this.homeTimer = window.setTimeout(() => {
      this.homeTimer = 0;
      if (this.screen !== "home") return;
      if (this.ui.querySelector(".modal-wrap")) { this.homeSoon(); return; }
      this.home();
    }, 300);
  }

  /** what the big home button says about my seat: away from the table I still have to see that a hand runs, and that it waits for me */
  private seatState(): "none" | "seated" | "hand" | "watch" | "turn" {
    const s = this.d.store, tb = s.table, me = s.me, h = tb.hand;
    if (!tb.pads.includes(me)) return "none";
    if (!h) return "seated";
    if (!h.seats.includes(me)) return "watch";
    return duty(tb, me)?.step === "act" ? "turn" : "hand";
  }
  private homeSeat: ReturnType<App["seatState"]> = "none";
  private homeSeatChanged() {
    const st = this.seatState();
    if (st === this.homeSeat) return;
    const was = this.homeSeat;
    this.homeSeat = st;
    if (st === "turn" && was !== "turn") {
      // loud enough to notice while reading the rules: a sound and a toast above any open sheet
      audio.play("plink");
      this.toast(`🐸 ${t("home.turnToast")}`, true);
    }
    this.homeSoon();
  }
  private joinButton(): string {
    const s = this.d.store, f = s.frog, st = this.seatState();
    this.homeSeat = st;
    if (st === "none") return `<button class="btn big leaf" data-go="join">${t("join")}<small>${esc(s.name(s.me))} · ${t("level", { n: f.level })}</small></button>`;
    const h = s.table.hand, d = h ? duty(s.table, s.me) : null;
    const owe = d?.step === "act" ? d.legal.call : 0;
    const sub = st === "turn" ? (owe > 0 ? `${t("toCall", { n: owe })} · ${t("home.turnSub")}` : t("home.turnSub"))
      : st === "hand" ? t("home.inHand") : st === "watch" ? t("home.watch") : t("home.seated", { n: f.level });
    return `<button class="btn big ${st === "turn" ? "sun nudge" : "leaf"}" data-go="join">${t(st === "turn" ? "home.turn" : "home.back")}<small>${esc(sub)}</small></button>`;
  }

  home() {
    this.screen = "home";
    this.stopPractice();
    document.getElementById("splash")?.remove();
    const s = this.d.store, f = s.frog;
    const next = xpForLevel(f.level + 1);
    const p = loadPractice();
    this.ui.innerHTML = `<div class="home">
      <header class="top"><span class="grow"></span>${this.iconBtns()}</header>
      ${this.d.room.warning ? `<p class="note warn" role="alert">⚠️ ${esc(t(this.d.room.warning as Key))}</p>` : ""}
      <div class="brand">
        <div class="brand-pic">${frogSvg(f.look.color, 84)}<span class="brand-lock">${lockSvg(frogHex(f.look.color), 40)}</span></div>
        <h1>${t("title")}</h1>
        <p>${t("tagline")}</p>
      </div>
      ${this.joinButton()}
      <div class="grid2">
        <button class="btn" data-go="practice">${t("practice")}<small>${starSvg(true, 14)} ${p.stars.reduce((a, b) => a + b, 0)}/${PONDS * 3}</small></button>
        <button class="btn" data-go="frog">${t("myFrog")}<small>${t("xpTo", { n: Math.max(0, next - f.xp), l: f.level + 1 })}</small></button>
        <button class="btn" data-go="board">${t("board")}<small>${t("gallery")}</small></button>
        <button class="btn" data-go="explain">${t("explainer")}<small>🔒🫙🔑</small></button>
      </div>
      <button class="btn wide" data-go="how">${t("howTo")}<small>${t("howToSub")} ${cardHtml(12, this.four)}${cardHtml(11, this.four)}</small></button>
      <p class="note">${pebbleSvg(16)} ${t("playMoney")}</p>
      ${this.d.room.mode === "local" ? `<p class="note">${esc(this.d.room.myName)} · local</p>` : ""}
    </div><div class="toasts home-toasts" id="toasts" aria-live="polite"></div>`;
    this.ui.querySelector(".home")!.addEventListener("click", (ev) => {
      const el = (ev.target as HTMLElement).closest<HTMLElement>("button");
      if (!el) return;
      if (this.chrome(el)) return;
      this.autoResume = false;
      audio.unlock();
      audio.play("tap");
      const go = el.dataset.go;
      if (go === "join") this.join();
      else if (go === "practice") this.ponds();
      else if (go === "frog") this.myFrog();
      else if (go === "board") this.board();
      else if (go === "explain") this.explainer();
      else if (go === "how") this.howTo();
    });
    this.pond.setTableVisible(false);
    this.pond.setViewport({ x: 0, y: 0, w: this.ui.clientWidth, h: this.ui.clientHeight });
    this.applyScene();
  }

  private join() {
    this.autoResume = false;
    this.screen = "table";
    this.table();
    if (!ls.get("lockcroak.seenExplainer")) { ls.set("lockcroak.seenExplainer", "1"); this.explainer(); }
  }

  /** after a reload: back to the table at once when I still sit at it (until I tap something on home) */
  private autoResume = true;
  resumeIfSeated(): boolean {
    const s = this.d.store;
    if (!this.autoResume || this.screen !== "home" || this.ui.querySelector(".modal-wrap") || !s.table.pads.includes(s.me)) return false;
    this.autoResume = false;
    this.screen = "table";
    this.table();
    return true;
  }

  // ------------------------------------------------------------ table

  table() {
    this.screen = "table";
    this.raiseOpen = false;
    this.pond.setTableVisible(true);
    document.getElementById("splash")?.remove();
    this.ui.innerHTML = `<div class="tablebox">
      <header class="hud">
        <button class="icon-btn" data-act="back" aria-label="${t("back")}">‹</button>
        <div class="status" id="status" role="status" aria-live="polite"></div>
        <span class="grow-s"></span>
        <div class="pill" id="glints" title="${t("glints")}">${pebbleSvg(18)}<b></b></div>
        <button class="icon-btn" data-act="menu" aria-label="${t("settings")}">⋯</button>
        ${this.iconBtns()}
      </header>
      <div class="toasts" id="toasts" aria-live="polite"></div>
      <footer class="act panel" id="act"></footer>
    </div>`;
    this.actHtml = "";
    const box = this.ui.querySelector(".tablebox")!;
    box.addEventListener("click", (ev) => this.onTableClick(ev));
    box.addEventListener("input", (ev) => {
      const r = ev.target as HTMLInputElement;
      if (r.id === "raise") { this.raiseTo = Number(r.value); this.paintRaise(); }
    });
    this.render();
  }

  private renderSoon() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; if (this.screen === "table") this.render(); else this.applyScene(); });
  }

  /**
   * Colours as drawn: two frogs at one table never share a colour (their padlocks must differ).
   * Frogs that picked a colour in their profile keep it first, in pad order; the rest take the next
   * free one. Every client computes the same from the same table.
   */
  private colorOf = (u: string): number => {
    const S = this.S, tb = S.table;
    const key = tb.pads.map((m) => (m ? `${m}:${S.colorOf(m)}:${S.frogOf(m) ? 1 : 0}` : "")).join("|");
    if (key !== this.colorKey) {
      this.colorKey = key;
      const used = new Set<number>(), m = new Map<string, number>();
      const seated = tb.pads.filter((x): x is string => !!x);
      for (const pass of [true, false]) {
        for (const x of seated) {
          if (!!S.frogOf(x) !== pass) continue;
          let c = S.colorOf(x);
          if (used.has(c)) c = [0, 1, 2, 3, 4, 5].find((k) => !used.has(k)) ?? c;
          used.add(c);
          m.set(x, c);
        }
      }
      this.colorMap = m;
    }
    return this.colorMap.get(u) ?? S.colorOf(u);
  };
  private colorKey = "";
  private colorMap = new Map<string, number>();

  private applyScene() {
    const S = this.S, P = this.P;
    this.pond.setSitHints(!this.practice);
    const fresh = S.fresh[S.fresh.length - 1] ?? null;
    const w = P.currentWait();
    this.pond.apply(buildScene({
      me: S.me, table: S.table, name: (u) => S.name(u), colorOf: this.colorOf, hatOf: (u) => S.frogOf(u)?.look.hat ?? 0,
      hole: P.hole(), verdict: fresh, wait: w ? { deadline: w.deadline, ...(w.grace !== undefined ? { grace: w.grace } : {}) } : null, four: this.four,
    }));
  }

  private render() {
    const S = this.S;
    const tb = S.table;
    const me = S.me;
    const st = document.getElementById("status");
    if (!st) return;
    st.textContent = this.statusText();
    const g = this.ui.querySelector("#glints b");
    if (g) g.textContent = tb.pads.includes(me) || tb.stacks[me] !== undefined ? String(S.stackOf(me)) : "–";
    this.renderAct();
    this.applyScene();
    this.fit();
    // the dragonfly turns orange: a nervous gulp, once per turn
    const h = tb.hand, w = this.P.currentWait();
    if (h && w?.grace && h.phase === "bet" && w.who[0] === me && this.now() > w.grace) {
      const k = `${h.id}|${h.bet.seq}`;
      if (this.hurried !== k) { this.hurried = k; audio.play("gulp"); this.toast(t("hurry")); }
    }
  }

  private statusText(): string {
    const S = this.S, tb = S.table, h = tb.hand;
    if (S.syncing && !h) return t("syncing");
    if (!h) {
      if (this.practice) return t("pondHands", { n: Math.min(POND_HANDS, this.practice.hands() + 1), m: POND_HANDS });
      return "";
    }
    switch (h.phase) {
      case "keys":
      case "shuffle": return waitingLine(h.phase, missing(h), S.me, (m) => S.name(m));
      case "bet": { const a = h.bet.seats[h.bet.actor]?.id; return a === S.me ? t("yourTurn") : t("ph.bet", { who: a ? S.name(a) : "" }); }
      default: return t(`ph.${h.phase}` as Key);
    }
  }

  private renderAct() {
    const el = document.getElementById("act");
    if (!el) return;
    const S = this.S, tb = S.table, me = S.me, h = tb.hand, now = this.now();
    const badge = this.practice ? `<p class="badge">🎓 ${t("practiceLabel")}</p>` : this.d.jar.real ? "" : `<p class="badge warn" title="${esc(t("testJar"))}">🧪 ${t("testJar").split(":")[0]}</p>`;
    let body = "";
    const seated = tb.pads.includes(me);
    if (!seated) {
      body = this.practice ? "" : `<p class="hint">${t("tapPad")}</p><p class="hint small"><button class="link" data-a="how">${t("howTo")}</button></p>`;
    } else if (h && h.seats.includes(me)) {
      const d = duty(tb, me);
      if (d?.step === "act") body = this.betting(d.legal);
      else body = `<p class="hint">${esc(this.holeLine())}</p>`;
    } else if (h) {
      body = `<p class="hint">${t("watching")}</p>`;
    } else if (this.practice) {
      body = `<p class="hint">${esc(this.lastResultLine() || t("pondHands", { n: Math.min(POND_HANDS, this.practice.hands() + 1), m: POND_HANDS }))}</p>`;
    } else {
      const canStart = !!predictHand(tb, now) && eligible(tb, me, now) && !this.P.starting;
      let why = "";
      if (banned(tb, me, now)) why = t("banned", { n: tb.ban[me]?.hands ?? 0 });
      else if (tb.out[me]) why = t("sittingOut");
      else if ((tb.stacks[me] ?? START_STACK) <= 0) why = t("busted");
      else if (!canStart) why = t("waitFrogs");
      body = `${this.lastResultLine() ? `<p class="hint result">${esc(this.lastResultLine())} ${this.S.lastVerdict() ? `<button class="link" data-a="details">${t("details")}</button>` : ""}</p>` : ""}
        <div class="row">
          <button class="btn big leaf" data-a="next" ${canStart ? "" : "disabled"}>${t("nextHand")}</button>
        </div>
        ${why ? `<p class="hint">${esc(why)}</p>` : ""}
        <div class="row small">
          ${canRefill(tb, me, now) ? `<button class="btn tiny sun" data-a="refill">${t("refill")}</button>` : ""}
          ${tb.out[me] ? `<button class="btn tiny" data-a="back">${t("imBack")}</button>` : `<button class="btn tiny" data-a="out">${t("sitOut")}</button>`}
          <button class="btn tiny" data-a="leave">${t("leave")}</button>
        </div>`;
    }
    // rewrite only when the markup changed: a button must not be swapped under a finger, nor a slider mid-drag
    const html = badge + body;
    if (html !== this.actHtml || !el.firstChild) { el.innerHTML = html; this.actHtml = html; }
    const r = document.getElementById("raise") as HTMLInputElement | null;
    if (r && document.activeElement !== r) r.value = String(this.raiseTo);
    if (this.raiseOpen) this.paintRaise();
  }

  private holeLine(): string {
    const hole = this.P.hole();
    const b = this.S.table.hand?.board ?? [];
    if (!hole) return this.statusText();
    if (b.length >= 3) { const hv = evaluate([...hole, ...b]); return handName(hv.cat, hv.ranks); }
    return this.statusText();
  }

  private lastResultLine(): string {
    const v = this.S.lastVerdict();
    if (!v) return "";
    return [this.verdictText(v), this.myPart(v), v.kind === "ok" ? t("allGreen") : ""].filter(Boolean).join(" ");
  }

  /** what my own hand was, so a beginner sees why it was won or lost */
  private myPart(v: Verdict): string {
    const me = this.S.me;
    if (v.kind !== "ok" || !v.seats.includes(me)) return "";
    const won = (v.payout?.pots ?? []).some((p) => p.winners.includes(me));
    const mine = v.shown[me];
    if (mine && v.board.length === 5) {
      if (won) return "";
      const hv = evaluate([...mine, ...v.board]);
      return t("youHad", { hand: handPhrase(hv.cat, hv.ranks, "acc") });
    }
    return won ? "" : t("youFolded");
  }

  private verdictText(v: Verdict): string {
    return verdictLine(v, this.S.me, (m) => this.S.name(m));
  }

  private announce(s: Store) {
    const v = s.fresh[s.fresh.length - 1];
    if (!v || v.hand === this.shownVerdict) return;
    this.shownVerdict = v.hand;
    if (this.screen !== "table") return;
    // seated frogs read the result in the panel below; only onlookers get it as a toast
    if (!s.table.pads.includes(s.me)) this.toast(this.verdictText(v) + (v.kind === "ok" ? ` ${t("allGreen")}` : ""), true);
    const b = s.cache.gallery.find((g) => g.hand === v.hand);
    if (b) this.toast(`🎭 ${t("bluffNew", { who: s.name(b.bluffer), cards: b.bluffCards.map((c) => cardHtml(c, this.four)).join(" ") })}`, false, true);
  }

  // ------------------------------------------------------------ betting

  private betting(lg: Legal): string {
    const h = this.S.table.hand!;
    const meSeat = h.bet.seats.find((s) => s.id === this.S.me)!;
    const cc = lg.check ? t("check") : t("call", { n: lg.call });
    const canRaise = !!lg.raise || lg.allin > 0;
    if (lg.raise && (this.raiseTo < lg.raise.min || this.raiseTo > lg.raise.max)) this.raiseTo = lg.raise.min;
    const kind = lg.raise?.kind ?? (h.bet.toCall > 0 ? "raise" : "bet");
    return `<p class="hint turn">${t("yourTurn")}${lg.call ? ` · ${t("toCall", { n: lg.call })}` : ""}</p>
      <div class="row bet">
        <button class="btn berry" data-a="fold" ${lg.fold ? "" : "disabled"}>${t("fold")}<small>${t("foldHint")}</small></button>
        <button class="btn leaf" data-a="cc">${cc}<small>${lg.check ? t("checkHint") : t("callHint")}</small></button>
        ${canRaise ? `<button class="btn sun" data-a="raise" aria-expanded="${this.raiseOpen}">${kind === "bet" ? t("betBtn") : t("raiseBtn")}<small>${t("raiseHint")}</small></button>` : ""}
      </div>
      ${this.raiseOpen && canRaise ? `<div class="raise-box">
        <div class="row small">
          <button class="btn tiny" data-q="half">${t("halfPot")}</button>
          <button class="btn tiny" data-q="pot">${t("pot")}</button>
          <button class="btn tiny" data-q="all">${t("allin")}</button>
        </div>
        ${lg.raise ? `<input type="range" id="raise" min="${lg.raise.min}" max="${lg.raise.max}" step="10" aria-label="${t("raise", { n: "" })}">` : ""}
        <button class="btn sun wide" data-a="go" id="raiseGo"></button>
      </div>` : ""}
      <p class="hint small">${pebbleSvg(14)} ${meSeat.stack}</p>`;
  }

  private paintRaise() {
    const h = this.S.table.hand;
    const d = h ? duty(this.S.table, this.S.me) : null;
    const go = document.getElementById("raiseGo");
    if (!go || !d || d.step !== "act") return;
    const lg = d.legal;
    const all = !lg.raise || this.raiseTo >= lg.raise.max;
    const kind = lg.raise?.kind ?? "bet";
    go.textContent = all ? `${t("allin")} (${lg.allin})` : kind === "bet" ? t("bet", { n: this.raiseTo }) : t("raise", { n: this.raiseTo });
  }

  private quick(q: string, lg: Legal) {
    const h = this.S.table.hand!;
    if (q === "all" || !lg.raise) { this.raiseTo = lg.raise?.max ?? lg.allin; }
    else {
      const pot = h.bet.seats.reduce((a, s) => a + s.total, 0);
      const me = h.bet.seats.find((s) => s.id === this.S.me)!;
      const callFirst = h.bet.toCall - me.street;
      const size = (pot + callFirst) * (q === "half" ? 0.5 : 1);
      const to = Math.round((h.bet.toCall + size) / 10) * 10;
      this.raiseTo = Math.max(lg.raise.min, Math.min(lg.raise.max, to));
    }
    const r = document.getElementById("raise") as HTMLInputElement | null;
    if (r) r.value = String(this.raiseTo);
    this.paintRaise();
  }

  private async doAct(a: Action) {
    this.raiseOpen = false;
    audio.play("tap");
    const ok = await this.P.act(a);
    if (!ok) this.renderSoon();
  }

  private onTableClick(ev: Event) {
    const el = (ev.target as HTMLElement).closest<HTMLElement>("button");
    if (!el) return;
    if (this.chrome(el)) return;
    audio.unlock();
    if (el.dataset.act === "back") { audio.play("tap"); this.home(); return; }
    if (el.dataset.act === "menu") { audio.play("tap"); this.menu(); return; }
    const S = this.S, tb = S.table;
    const d = duty(tb, S.me);
    const lg = d?.step === "act" ? d.legal : null;
    if (el.dataset.q && lg) { audio.play("tap"); this.quick(el.dataset.q, lg); return; }
    switch (el.dataset.a) {
      case "fold": if (lg) void this.doAct({ a: "fold" }); break;
      case "cc": if (lg) void this.doAct(lg.check ? { a: "check" } : { a: "call" }); break;
      case "raise": audio.play("tap"); this.raiseOpen = !this.raiseOpen; if (lg?.raise && this.raiseTo < lg.raise.min) this.raiseTo = lg.raise.min; this.render(); break;
      case "go":
        if (lg) {
          if (!lg.raise || this.raiseTo >= lg.raise.max) void this.doAct({ a: "allin" });
          else void this.doAct({ a: lg.raise.kind, to: this.raiseTo });
        }
        break;
      case "next": audio.play("tap"); el.setAttribute("disabled", ""); void this.P.startHand().then(() => this.renderSoon()); break;
      case "refill": audio.play("plink"); void this.P.seat("refill"); break;
      case "out": audio.play("tap"); void this.P.seat("out"); break;
      case "back": audio.play("tap"); void this.P.seat("back"); break;
      case "leave": void this.confirm(t("leave") + "?").then((y) => { if (y) void this.P.seat("leave"); }); break;
      case "details": this.audit(); break;
      case "how": audio.play("tap"); this.howTo(); break;
    }
  }

  private tapPad(pad: number) {
    if (this.screen !== "table" || this.practice) return;
    const tb = this.d.store.table;
    if (tb.pads.includes(this.d.store.me) || tb.pads[pad]) return;
    audio.unlock();
    audio.play("tap");
    void this.d.proto.seat("sit", pad);
  }

  /** the pond gets what the panels leave free */
  private fit() {
    const W = this.ui.clientWidth, H = this.ui.clientHeight;
    if (this.screen !== "table") { this.pond.setViewport({ x: 0, y: 0, w: W, h: H }); return; }
    const hud = this.ui.querySelector<HTMLElement>(".hud");
    const act = document.getElementById("act");
    const top = hud ? hud.offsetTop + hud.offsetHeight : 0;
    const land = W / Math.max(1, H) >= 5 / 4;
    if (land && act) this.pond.setViewport({ x: 0, y: top, w: W - act.offsetWidth - 12, h: H - top });
    else this.pond.setViewport({ x: 0, y: top, w: W, h: H - top - (act?.offsetHeight ?? 0) - 6 });
    // toasts sit under the top frog's name and between the side frogs, so they never hide a frog
    const toasts = document.getElementById("toasts");
    if (toasts) {
      const b = this.pond.toastBand(), r = this.ui.getBoundingClientRect();
      const w = Math.max(220, Math.min(420, b.width));
      toasts.style.top = `${Math.max(top + 4, Math.round(b.top - r.top))}px`;
      toasts.style.width = `${Math.round(w)}px`;
      toasts.style.left = `${Math.round(b.left - r.left + b.width / 2)}px`;
    }
  }

  // ------------------------------------------------------------ sheets

  private sheet(html: string, onMount?: (box: HTMLElement, close: () => void) => void, cls = ""): () => void {
    const wrap = document.createElement("div");
    wrap.className = "modal-wrap";
    wrap.innerHTML = `<div class="sheet panel ${cls}" role="dialog" aria-modal="true">${html}<button class="btn close-x" data-close aria-label="${t("close")}">✕</button></div>`;
    const close = () => { wrap.classList.add("out"); setTimeout(() => wrap.remove(), isReduced() ? 0 : 160); };
    wrap.addEventListener("click", (e) => {
      const tg = e.target as HTMLElement;
      if (tg === wrap || tg.closest("[data-close]")) { audio.play("tap"); close(); }
    });
    this.ui.appendChild(wrap);
    onMount?.(wrap.querySelector(".sheet")!, close);
    (wrap.querySelector("button:not([data-close])") as HTMLElement | null)?.focus?.();
    return close;
  }

  private confirm(text: string): Promise<boolean> {
    return new Promise((res) => {
      let done = false;
      const close = this.sheet(`<p class="big-text">${esc(text)}</p><div class="row"><button class="btn" data-no>${t("back")}</button><button class="btn leaf" data-yes>${t("ok")}</button></div>`, (box, cl) => {
        box.querySelector("[data-yes]")!.addEventListener("click", () => { done = true; res(true); cl(); });
        box.querySelector("[data-no]")!.addEventListener("click", () => { done = true; res(false); cl(); });
      });
      void close;
      setTimeout(() => { if (!document.querySelector(".modal-wrap") && !done) res(false); }, 60_000);
    });
  }

  explainer() {
    let i = 1;
    const paint = (box: HTMLElement) => {
      const n = i as 1 | 2 | 3 | 4;
      box.querySelector(".ex")!.innerHTML = `${explainerSvg(n)}<h2>${n}. ${t(`ex.${n}t` as Key)}</h2><p>${t(`ex.${n}` as Key)}</p>
        <div class="dots">${[1, 2, 3, 4].map((k) => `<i class="${k === n ? "on" : ""}"></i>`).join("")}</div>`;
      box.querySelector<HTMLElement>("[data-next]")!.textContent = n < 4 ? t("exNext") : t("exDone");
    };
    this.sheet(`<div class="ex"></div><div class="row"><button class="btn leaf wide" data-next></button></div>`, (box, close) => {
      paint(box);
      box.querySelector("[data-next]")!.addEventListener("click", () => {
        audio.play(i === 1 ? "lock" : i === 2 ? "shake" : i === 3 ? "key" : "marimba");
        if (i >= 4) close(); else { i++; paint(box); }
      });
    }, "ex-sheet");
  }

  /** poker in one minute: the goal, the cards, the four choices, the blinds and which hand wins */
  howTo() {
    const c = (r: number, su: number) => su * 13 + r;
    // example hands, best first (rank 0 = two ... 12 = ace; suit 0 clubs, 1 diamonds, 2 hearts, 3 spades)
    const ex: number[][] = [
      [c(12, 2), c(11, 2), c(10, 2), c(9, 2), c(8, 2)],
      [c(7, 3), c(6, 3), c(5, 3), c(4, 3), c(3, 3)],
      [c(6, 0), c(6, 1), c(6, 2), c(6, 3), c(11, 0)],
      [c(10, 0), c(10, 2), c(10, 3), c(3, 1), c(3, 2)],
      [c(12, 1), c(9, 1), c(6, 1), c(2, 1), c(0, 1)],
      [c(8, 0), c(7, 2), c(6, 3), c(5, 1), c(4, 0)],
      [c(5, 0), c(5, 1), c(5, 3), c(11, 2), c(0, 0)],
      [c(9, 1), c(9, 3), c(2, 0), c(2, 2), c(12, 0)],
      [c(8, 2), c(8, 3), c(11, 1), c(4, 0), c(1, 2)],
      [c(12, 3), c(10, 0), c(7, 1), c(3, 2), c(1, 0)],
    ];
    const ranks = ex.map((cards, i) => `<li><span class="muted">${10 - i}.</span> <span class="cards">${cards.map((x) => cardHtml(x, this.four)).join("")}</span><br>${t(`rk.${9 - i}` as Key)}</li>`).join("");
    this.sheet(`<h2>${t("howTo")}</h2>
      <h3>${t("how.goalT")}</h3><p>${t("how.goal")}</p>
      <h3>${t("how.cardsT")}</h3><p>${t("how.cards")}</p>
      <h3>${t("how.turnT")}</h3><p>${t("how.turn")}</p>
      <ul class="how">
        <li><b class="chip berry">${t("fold")}</b> ${t("how.fold")}</li>
        <li><b class="chip leaf">${t("check")}</b> ${t("how.check")}</li>
        <li><b class="chip leaf">${t("call", { n: "" }).trim()}</b> ${t("how.call")}</li>
        <li><b class="chip sun">${t("raiseBtn").replace("…", "")}</b> ${t("how.raise")}</li>
        <li><b class="chip sun">${t("allin")}</b> ${t("how.allin")}</li>
      </ul>
      <h3>${t("how.blindsT")}</h3><p>${t("how.blinds")}</p>
      <h3>${t("how.ranksT")}</h3><p>${t("how.ranks")}</p>
      <ol class="ranks">${ranks}</ol>
      <p class="note">🎓 ${t("how.tip")}</p>`, undefined, "how-sheet");
  }

  private menu() {
    const S = this.d.store;
    const tb = S.table;
    const seated = tb.pads.includes(S.me);
    this.sheet(`<h2>${t("settings")}</h2>
      <label class="set"><span>${t("volume")}</span><input type="range" min="0" max="1" step="0.05" value="${audio.vol}" data-set="vol"></label>
      <label class="set"><span>${t("night")}</span><input type="checkbox" ${audio.bedOn ? "checked" : ""} data-set="bed"></label>
      <label class="set"><span>${t("deck4")}</span><input type="checkbox" ${this.four ? "checked" : ""} data-set="deck4"></label>
      <div class="col">
        <button class="btn" data-m="how">${t("howTo")}</button>
        <button class="btn" data-m="explain">${t("explainer")}</button>
        <button class="btn" data-m="board">${t("board")}</button>
        ${this.S.lastVerdict() ? `<button class="btn" data-m="details">${t("details")}</button>` : ""}
        ${!this.practice && seated && !tb.hand ? `<button class="btn" data-m="leave">${t("leave")}</button>` : ""}
      </div>`, (box, close) => {
      box.addEventListener("input", (e) => {
        const el = e.target as HTMLInputElement;
        if (el.dataset.set === "vol") audio.setVolume(Number(el.value));
      });
      box.addEventListener("change", (e) => {
        const el = e.target as HTMLInputElement;
        if (el.dataset.set === "bed") audio.setBed(el.checked);
        if (el.dataset.set === "deck4") { this.four = el.checked; ls.set("lockcroak.deck4", el.checked ? "1" : "0"); this.renderSoon(); }
      });
      box.addEventListener("click", (e) => {
        const m = (e.target as HTMLElement).closest<HTMLElement>("[data-m]")?.dataset.m;
        if (!m) return;
        close();
        if (m === "explain") this.explainer();
        if (m === "how") this.howTo();
        if (m === "board") this.board();
        if (m === "details") this.audit();
        if (m === "leave") void this.P.seat("leave");
      });
    });
  }

  /** the pond tells all: who checked what, everybody's cards */
  audit() {
    const S = this.S;
    const v = S.lastVerdict();
    if (!v) return;
    const bad = new Map(v.faults.map((f) => [f.mxid, f] as const));
    const rows = v.seats.map((m, i) => {
      const f = bad.get(m);
      const red = v.kind === "void-audit" && v.offenders.includes(m);
      const c0 = v.cards?.[2 * i], c1 = v.cards?.[2 * i + 1];
      const delta = v.delta[m] ?? 0;
      return `<li>${lockSvg(frogHex(this.colorOf(m)), 28, red || (f && v.kind !== "ok") ? "red" : "green")}
        <b>${esc(m === S.me ? t("you") : S.name(m))}</b>
        <span class="muted">${f ? t("auditBad", { why: tk(`why.${f.reason}`, {}, "why.other") }) : t("auditOk")}</span>
        <span class="cards">${c0 != null && c1 != null ? cardHtml(c0, this.four) + cardHtml(c1, this.four) : ""}</span>
        <span class="delta ${delta > 0 ? "up" : delta < 0 ? "down" : ""}">${delta > 0 ? "+" : ""}${delta}</span></li>`;
    }).join("");
    this.sheet(`<h2>${t("auditTitle")}</h2><p class="muted">${t("auditSub")}</p>
      <p>${esc(this.verdictText(v))}</p>
      <ul class="audit">${rows}</ul>
      ${v.board.length ? `<p>${v.board.map((c) => cardHtml(c, this.four)).join(" ")}</p>` : ""}
      ${this.d.jar.real || !this.practice ? "" : `<p class="note">🎓 ${t("practiceLabel")}</p>`}`);
  }

  board() {
    const S = this.d.store;
    const frogs = [...Object.entries(S.cache.frogs), [S.me, S.frog] as const]
      .filter(([, f]) => f.hands > 0 || f.xp > 0 || true)
      .sort((a, b) => b[1].xp - a[1].xp || b[1].hands - a[1].hands);
    const rows = frogs.filter(([, f]) => f.hands > 0).map(([m, f]) => `<li>${frogSvg(f.look.color, 36)}
      <div><b>${esc(m === S.me ? `${S.name(m)} (${t("you")})` : S.name(m))}</b><br><span class="muted">${t("level", { n: levelOf(f.xp) })} · ${t("handsPlayed")} ${f.hands} · ${t("honest")} ${f.bestHonest}</span></div>
      <div class="right"><span class="muted">${t("biggestPot")}</span> <b>${f.biggestPot}</b>${f.best ? `<br><span class="muted">${esc(handName(f.best.rank, rankList(f.best.cards)))}</span>` : ""}
      <br>${f.medals.map((id) => MEDALS.find((x) => x.id === id)?.icon ?? "").join("")}</div></li>`).join("");
    const gal = S.cache.gallery.map((b) => `<li><span class="mask">🎭</span><div><b>${t("galleryItem", { who: esc(S.name(b.bluffer)), victim: esc(S.name(b.victim)), n: b.pot })}</b><br>
      ${b.bluffCards.map((c) => cardHtml(c, this.four)).join("")} <span class="muted">vs</span> ${b.victimCards.map((c) => cardHtml(c, this.four)).join("")} · ${b.board.map((c) => cardHtml(c, this.four)).join("")}</div></li>`).join("");
    const pl = S.power;
    const canOpen = this.d.room.mode === "matrix" && canOpenState(pl, S.me, FROG, S.creators);
    this.sheet(`<h2>${t("board")}</h2>
      <h3>${t("boardFrogs")}</h3>${rows ? `<ul class="frogs">${rows}</ul>` : `<p class="muted">${t("boardEmpty")}</p>`}
      <h3>${t("gallery")}</h3>${gal ? `<ul class="gallery">${gal}</ul>` : `<p class="muted">${t("galleryEmpty")}</p>`}
      ${canOpen ? `<button class="btn tiny" data-open>${t("openState")}</button>` : ""}`, (box) => {
      box.querySelector("[data-open]")?.addEventListener("click", async () => {
        if (!this.d.room.requestMore || !pl) return;
        if (!(await this.d.room.requestMore([powerSendCap]))) return;
        const next = openStateFor(pl, FROG);
        if (next) await this.d.room.sendState(POWER, "", next).catch(() => undefined);
      });
    });
  }

  myFrog() {
    const S = this.d.store;
    const paint = (box: HTMLElement) => {
      const f = S.frog;
      const u = unlocks(f.level);
      box.querySelector(".frog-edit")!.innerHTML = `<div class="frog-big">${frogSvg(f.look.color, 110)}</div>
        <p class="center"><b>${esc(S.name(S.me))}</b> · ${t("level", { n: f.level })}<br><span class="muted">${t("xpTo", { n: Math.max(0, xpForLevel(f.level + 1) - f.xp), l: f.level + 1 })}</span></p>
        <h3>${t("color")}</h3>
        <div class="choices">${[0, 1, 2, 3, 4, 5].map((c) => `<button class="choice${f.look.color === c ? " on" : ""}" data-color="${c}" aria-label="${t(`c.${c}` as Key)}" ${c < u.colors ? "" : "disabled"}>${frogSvg(c, 40)}<small>${t(`c.${c}` as Key)}</small></button>`).join("")}</div>
        <h3>${t("hat")}</h3>
        <div class="choices">${[0, 1, 2, 3, 4, 5, 6].map((h) => `<button class="choice${f.look.hat === h ? " on" : ""}" data-hat="${h}" ${h < u.hats ? "" : "disabled"}><small>${t(`hat.${h}` as Key)}</small>${h < u.hats ? "" : `<small class="muted">${t("lockedAt", { n: Math.max(2, h + 1) })}</small>`}</button>`).join("")}</div>
        <h3>${t("medals")}</h3>
        <ul class="medals">${MEDALS.map((m) => {
          const got = f.medals.includes(m.id);
          return `<li class="${got ? "got" : ""}"><span class="medal${got ? " on" : ""}" aria-hidden="true">${m.icon}</span>
            <div><b>${esc(getLang() === "de" ? m.de : m.en)}</b>${got ? ` <span class="tag">✓ ${t("medalGot")}</span>` : ""}<br><span class="muted">${tk(`md.${m.id}`)}</span></div></li>`;
        }).join("")}</ul>`;
    };
    this.sheet(`<h2>${t("myFrog")}</h2><div class="frog-edit"></div>`, (box) => {
      paint(box);
      box.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("button");
        if (!b || b.hasAttribute("disabled")) return;
        if (b.dataset.color) { audio.play("croak", { rate: [1, 0.82, 1.18, 1.32, 0.7, 1.08][Number(b.dataset.color)] }); S.setLook({ color: Number(b.dataset.color) }); paint(box); }
        if (b.dataset.hat) { audio.play("tap"); S.setLook({ hat: Number(b.dataset.hat) }); paint(box); }
      });
    });
  }

  // ------------------------------------------------------------ practice

  ponds() {
    const p = loadPractice();
    const list = Array.from({ length: PONDS }, (_, i) => {
      const n = i + 1, open = pondOpen(p, n), bots = POND_BOTS[i]!.length;
      return `<li><button class="pond-btn" data-pond="${n}" ${open ? "" : "disabled"}>
        <b>${t("pond", { n })}</b><span class="muted">${bots === 1 ? t("pondBot") : t("pondBots", { n: bots })}</span>
        <span class="stars">${[0, 1, 2].map((k) => starSvg((p.stars[i] ?? 0) > k, 18)).join("")}</span>
        ${open ? "" : `<small class="muted">${t("pondLocked", { n: n - 1 })}</small>`}</button></li>`;
    }).join("");
    this.sheet(`<h2>${t("practice")}</h2><p class="muted">${t("starsHow")}</p><ul class="ponds">${list}</ul>`, (box, close) => {
      box.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-pond]");
        if (!b || b.hasAttribute("disabled")) return;
        audio.play("tap");
        close();
        void this.startPractice(Number(b.dataset.pond));
      });
    });
  }

  private async startPractice(n: number) {
    this.stopPractice();
    const g = new PracticeGame({
      pond: n, seed: Math.floor(Math.random() * 1e9), jar: this.practiceJar, myName: this.d.store.name(this.d.store.me),
      pace: isReduced() ? { step: 60, act: 300, next: 800 } : { step: 300, act: 800, next: 1800 },
      onEnd: (r) => this.pondEnd(r),
    });
    this.practice = g;
    // bots wear their own colour (Pip, Bo, ...); I look like my frog
    const myLook = this.d.store.frog.look;
    const botColors = [0, 1, 2, 3, 4, 5].filter((c) => c !== myLook.color);
    g.store.colorOf = (u: string) => (u === g.room.me ? myLook.color : botColors[Math.max(0, g.bots.findIndex((b) => b.mxid === u)) % botColors.length]!);
    this.practiceOff = g.store.on((why) => this.onStore(g.store, why));
    this.screen = "table";
    this.table();
    await g.start();
    this.renderSoon();
  }

  private stopPractice() {
    this.practiceOff?.();
    this.practiceOff = null;
    this.practice?.stop();
    this.practice = null;
  }

  private pondEnd(r: PondResult) {
    let p = loadPractice();
    p = recordResult(p, r, Date.now());
    savePractice(p);
    const mp = marcadeProgress(p);
    reportProgress(this.d.room, mp.stars, mp.level);
    for (const id of medalsFromPractice(p, r.hands)) {
      if (reportMedal(this.d.room, id, getLang())) {
        const def = MEDALS.find((x) => x.id === id);
        if (def && !this.d.store.frog.medals.includes(id)) this.toast(`${def.icon} ${t("medal", { name: getLang() === "de" ? def.de : def.en })}`);
      }
    }
    audio.play(r.stars > 0 ? "cheer" : "bloop");
    const hasNext = r.pond < PONDS && highestOpen(p) > r.pond;
    this.sheet(`<h2>${t("pondOver")}</h2>
      <p class="stars big">${[0, 1, 2].map((k) => starSvg(r.stars > k, 44)).join("")}</p>
      <p class="center">${r.stars ? t("pondStarsN", { n: r.end }) : t("pondStars0", { n: r.end })}</p>
      <p class="muted center">${t("starsHow")}</p>
      <div class="row"><button class="btn" data-p="quit">${t("quit")}</button><button class="btn leaf" data-p="again">${t("again")}</button>${hasNext ? `<button class="btn sun" data-p="next">${t("nextPond")}</button>` : ""}</div>`, (box, close) => {
      box.addEventListener("click", (e) => {
        const a = (e.target as HTMLElement).closest<HTMLElement>("[data-p]")?.dataset.p;
        if (!a) return;
        close();
        if (a === "quit") this.home();
        else void this.startPractice(a === "next" ? r.pond + 1 : r.pond);
      });
    });
  }

  // ------------------------------------------------------------ toasts

  toast(html: string, long = false, raw = false) {
    const box = document.getElementById("toasts") ?? this.ui;
    const el = document.createElement("div");
    el.className = "toast";
    if (raw) el.innerHTML = html; else el.textContent = html.replace(/<[^>]+>/g, "");
    box.appendChild(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, long ? 5200 : 3000);
    while (box.querySelectorAll(".toast").length > 3) box.querySelector(".toast")?.remove();
  }
}

function rankList(cards: number[]): number[] {
  const hv = evaluate(cards);
  return hv.ranks;
}
