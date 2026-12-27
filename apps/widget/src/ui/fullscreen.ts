/**
 * Make the game bigger, in whatever way the host allows (most direct first), like Sorting Socks:
 *  1. "native": the browser Fullscreen API (Element creates the widget iframe with allowFullscreen).
 *  2. "layout": Element's room widget layout `io.element.widgets.layout` (state, key ""), putting
 *     this widget into the "center" container. Only in Element, only with the capability approved;
 *     it changes the layout for everyone in the room, so the UI asks first.
 *  3. "tip": explain how this client makes widgets bigger.
 */
import { LAYOUT, layoutCapable, sendState } from "../net/capabilities";
import type { Room } from "../net/room";

export type FsMode = "native" | "layout" | "tip";
export type Host = "element" | "player" | "android" | "local" | "other";

type FsDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const doc = document as FsDoc;
const fsEnabled = () => !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
const fsElement = () => doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
const LAYOUT_CAP = sendState(LAYOUT, "");
const PREV_KEY = "lockcroak.layout.prev";

interface LayoutContent { widgets?: Record<string, { container?: string; [k: string]: unknown }>; [k: string]: unknown }

export type FsResult = { ok: true } | { ok: false; reason: "forbidden" | "denied" | "error"; msg: string };

export class Fullscreen {
  readonly host: Host;
  private layout: LayoutContent | null = null;
  private subs = new Set<() => void>();

  constructor(private room: Room) {
    const c = room.clientId;
    this.host = room.mode !== "matrix" ? "local"
      : c === "io.element.marcade" ? "player"
      : c.startsWith("io.element.android") ? "android"
      : c === "" || c.startsWith("io.element.") ? "element" : "other";
    const fire = () => this.subs.forEach((f) => f());
    document.addEventListener("fullscreenchange", fire);
    document.addEventListener("webkitfullscreenchange", fire);
    room.onEvent((e) => { if (e.type === LAYOUT && (e.state_key ?? "") === "") { this.layout = e.content as LayoutContent; fire(); } });
    if (this.layoutAllowed()) {
      void room.ready.then(async (ok) => {
        if (!ok) return;
        try {
          const cur = (await room.readState(LAYOUT, "")).find((e) => (e.state_key ?? "") === "");
          if (cur) { this.layout = cur.content as LayoutContent; fire(); }
        } catch { /* learn it when we set it */ }
      });
    }
  }

  onChange(f: () => void) { this.subs.add(f); return () => this.subs.delete(f); }
  private layoutAllowed() { return this.room.mode === "matrix" && !!this.room.widgetId && layoutCapable(this.room.clientId); }

  mode(): FsMode {
    if (fsEnabled()) return "native";
    if (this.layoutAllowed() && (!this.room.has || this.room.has(LAYOUT_CAP))) return "layout";
    return "tip";
  }

  isOn(): boolean {
    if (fsElement()) return true;
    return this.layout?.widgets?.[this.room.widgetId]?.container === "center";
  }

  async toggleNative(): Promise<FsResult> {
    try {
      if (fsElement()) await (doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.());
      else {
        const el = document.documentElement as FsEl;
        await (el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el.webkitRequestFullscreen?.());
      }
      return { ok: true };
    } catch (e) { return { ok: false, reason: "error", msg: String(e) }; }
  }

  async toggleLayout(): Promise<FsResult> {
    const id = this.room.widgetId;
    let cur = this.layout;
    if (!cur) {
      try { cur = ((await this.room.readState(LAYOUT, "")).find((e) => (e.state_key ?? "") === "")?.content as LayoutContent) ?? null; } catch { cur = null; }
    }
    const widgets = { ...(cur?.widgets ?? {}) };
    if (widgets[id]?.container === "center") {
      let prev = "top";
      try { prev = localStorage.getItem(PREV_KEY) || "top"; } catch { /* default */ }
      widgets[id] = { ...widgets[id], container: prev };
    } else {
      const prev = widgets[id]?.container;
      try { localStorage.setItem(PREV_KEY, prev && prev !== "center" ? prev : "top"); } catch { /* ignore */ }
      for (const [k, v] of Object.entries(widgets)) if (k !== id && (v.container === "center" || v.container === "top")) widgets[k] = { ...v, container: "right" };
      widgets[id] = { ...widgets[id], container: "center" };
    }
    const next = { ...(cur ?? {}), widgets };
    try {
      await this.room.sendState(LAYOUT, "", next);
      this.layout = next;
      this.subs.forEach((f) => f());
      return { ok: true };
    } catch (e) {
      const s = `${String(e)} ${JSON.stringify((e as { data?: unknown }).data ?? "")}`;
      if (/M_FORBIDDEN|403|power level|not allowed to send/i.test(s)) return { ok: false, reason: "forbidden", msg: s };
      if (/Cannot send state|capabilit/i.test(s)) return { ok: false, reason: "denied", msg: s };
      return { ok: false, reason: "error", msg: s };
    }
  }
}
