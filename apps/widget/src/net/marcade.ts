/**
 * Medals and progress for the Marcade app (like Sorting Socks net/marcade.ts): the game tells the
 * host through two widget API actions, the host keeps them on the player's profile. Other hosts
 * (Element Web, the browser) refuse the actions; the refusal is ignored.
 *
 *   fromWidget io.marcade.medal    {id, name, icon}   -> {earned: true when new}
 *   fromWidget io.marcade.progress {stars, level}     -> {}
 *
 * Medal definitions (ids, EN/DE names, icons) live in packages/sim/src/medals.ts.
 */
import { MEDALS, medalName } from "@lockcroak/sim";
import type { Room } from "./room";

export type Lang = "en" | "de";
const sent = new Set<string>();

/** Tells a Marcade host about a medal (once per session; the host ignores repeats anyway) */
export function reportMedal(room: Pick<Room, "marcade">, id: string, lang: Lang): boolean {
  const m = MEDALS.find((x) => x.id === id);
  if (!m || sent.has(id) || !room.marcade) return false;
  sent.add(id);
  try {
    void room.marcade("io.marcade.medal", { id, name: medalName(id, lang), icon: m.icon }).catch(() => undefined);
  } catch { /* a host that throws synchronously */ }
  return true;
}

/** Tells a Marcade host the stars of the current pond (0..3) and the highest open pond */
export function reportProgress(room: Pick<Room, "marcade">, stars: number, level: number): void {
  if (!room.marcade) return;
  const s = Math.max(0, Math.min(3, Math.floor(stars)));
  try {
    void room.marcade("io.marcade.progress", { stars: s, level: Math.max(1, Math.floor(level)) }).catch(() => undefined);
  } catch { /* ignore */ }
}

/** for tests */
export const _resetMedals = () => sent.clear();
