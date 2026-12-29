/*
 * Lock & Croak - entry. The room connection (matrix-widget-api) is created synchronously at module
 * evaluation: Element sends its single capabilities request on iframe load, before any await
 * would have finished.
 */
import "@fontsource/fredoka/600.css";
import "@fontsource/nunito/600.css";
import "@fontsource/nunito/800.css";
import "./ui/styles.css";
import type { Evil } from "@lockcroak/sim";
import { makeClock } from "./clock";
import { initLang, onClientLanguage, t } from "./i18n";
import { cardsJar } from "./jar";
import { connectRoom, resolveRoom } from "./net/room";
import { Proto } from "./proto";
import { Store } from "./state";

const q = new URLSearchParams(location.search);
const DEV = import.meta.env.DEV;
initLang(q);
const now = makeClock(q, DEV);
const framed = connectRoom(q, now);
framed.onLanguage?.((l) => onClientLanguage(l));

/** dev builds only: `?dev=evil-shuffle` (also evil-sk, evil-seed, evil-share, evil-key) */
function evilFlag(): Evil {
  if (!DEV) return "none";
  const m = /^evil-(shuffle|sk|seed|share|key)$/.exec(q.get("dev") ?? "");
  return (m?.[1] as Evil | undefined) ?? "none";
}

async function boot() {
  await Promise.race([document.fonts.load("32px Fredoka"), new Promise((r) => setTimeout(r, 1500))]).catch(() => undefined);
  // a framed widget whose URL lost its settings: connect anyway if the host speaks the widget API,
  // else play offline with a visible warning (never silently)
  const room = await resolveRoom(framed, q, now);
  const jar = cardsJar();
  const store = new Store(room, { jar, now });
  const proto = new Proto(store, jar, { evil: evilFlag() });
  await store.load();
  const { App } = await import("./ui/app");
  const app = new App({ room, store, proto, jar, serverNow: now });
  app.home();
  app.resumeIfSeated();
  if (DEV) (window as unknown as { lockcroak: unknown }).lockcroak = { store, proto, app, room };
}

boot().catch((e) => {
  console.error(e);
  const s = document.getElementById("splash");
  if (s) s.innerHTML = `<p style="font:600 16px Nunito,sans-serif;color:#fff3c4;max-width:300px;text-align:center">${t("startFailed", { e: String(e).replace(/[<>&]/g, "") })}</p>`;
});
