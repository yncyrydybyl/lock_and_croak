/**
 * Medals for the Marcade app (`io.marcade.medal {id, name, icon}`). Pure detection; the widget
 * reports each at most once per session and stores the earned ids in the frog profile.
 */
import { CAT } from "./evaluator";
import { detectBluff } from "./gallery";
import { type Frog, PONDS, type Practice } from "./progress";
import type { Table, Verdict } from "./table";

export interface MedalDef {
  id: string;
  en: string;
  de: string;
  icon: string;
}

export const MEDALS: readonly MedalDef[] = [
  { id: "first_croak", en: "First Croak", de: "Erstes Quaken", icon: "🐸" },
  { id: "first_lock", en: "Snap!", de: "Klick!", icon: "🔒" },
  { id: "honest_lock", en: "Honest Lock", de: "Ehrliches Schloss", icon: "✅" },
  { id: "pond_shark", en: "Pond Shark", de: "Teichhai", icon: "🦈" },
  { id: "bluff_frog", en: "Bluff Frog", de: "Bluff-Frosch", icon: "🎭" },
  { id: "lily_royale", en: "Lily Pad Royale", de: "Seerosen-Royale", icon: "👑" },
  { id: "side_puddle", en: "Side Puddle", de: "Nebenpfütze", icon: "💧" },
  { id: "last_frog", en: "Last Frog Standing", de: "Letzter Frosch am Teich", icon: "🏆" },
  { id: "night_shift", en: "Night Shift", de: "Nachtschicht", icon: "🌙" },
  { id: "pond_master", en: "Pond Master", de: "Teichmeister", icon: "🎓" },
];
export type MedalId = (typeof MEDALS)[number]["id"];

export const HONEST_MEDAL = 25;
export const NIGHT_SHIFT = 100;
export const SHARK_POT = 1000;

/** medals frog `me` earns from one verdict at a room table (`frog` = profile after crediting it) */
export function medalsFromVerdict(v: Verdict, me: string, frog: Frog, table?: Table): MedalId[] {
  const out = new Set<MedalId>();
  if (!v.seats.includes(me)) return [];
  if (!(v.kind === "cancel" && v.offenders.includes(me))) {
    if (v.kind !== "cancel") out.add("first_lock");
  }
  if (frog.hands >= 1) out.add("first_croak");
  if (frog.honestStreak >= HONEST_MEDAL) out.add("honest_lock");
  if (frog.hands >= NIGHT_SHIFT) out.add("night_shift");
  if (v.kind === "ok" && v.payout) {
    const pots = v.payout.pots;
    const mine = pots.filter((p) => p.winners.includes(me));
    if (mine.some((p) => p.amount >= SHARK_POT)) out.add("pond_shark");
    if (v.endedBy === "showdown" && mine.length > 0 && v.scores?.[me] !== undefined && Math.floor(v.scores[me]! / 13 ** 5) >= CAT.straightFlush) out.add("lily_royale");
    if (pots.length > 1 && pots.slice(1).some((p) => p.winners.includes(me)) && !pots[0]!.winners.includes(me)) out.add("side_puddle");
    const b = detectBluff(v);
    if (b && b.bluffer === me) out.add("bluff_frog");
  }
  if (table && lastFrogStanding(table, me)) out.add("last_frog");
  return [...out];
}

/** frog `me` holds every glint at a table where a hand once had 4 or more frogs */
export function lastFrogStanding(t: Table, me: string): boolean {
  if (!t.verdicts.some((v) => v.seats.length >= 4 && v.kind === "ok")) return false;
  const seated = t.pads.filter((m): m is string => !!m);
  if (!seated.includes(me) || (t.stacks[me] ?? 0) <= 0) return false;
  return seated.every((m) => m === me || (t.stacks[m] ?? 0) === 0);
}

/** medals from practice: first_croak counts there too, pond_master is 3 stars on the last pond */
export function medalsFromPractice(p: Practice, handsPlayed: number): MedalId[] {
  const out: MedalId[] = [];
  if (handsPlayed >= 1) out.push("first_croak");
  if ((p.stars[PONDS - 1] ?? 0) >= 3) out.push("pond_master");
  return out;
}

export const medalName = (id: string, lang: "en" | "de") => {
  const m = MEDALS.find((x) => x.id === id);
  return m ? m[lang] : id;
};
