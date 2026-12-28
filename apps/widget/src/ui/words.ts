/**
 * Sentences that name frogs. When one of the named frogs is you, the sentence switches to its
 * "you" form ("Your lock is red", "Du hast 60 Glitzer verloren") instead of putting "you"/"du"
 * into a third-person template. Pure: no DOM, so the wording is unit-tested in EN and DE.
 */
import { type Verdict, evaluate } from "@lockcroak/sim";
import { handPhrase, t, tk, type Key } from "../i18n";

export type NameOf = (mxid: string) => string;
type Form = "you" | "youAcc";

/** "Pip", "Pip and Bo", "Pip, Bo and you": other frogs first, you last */
export function nameList(ids: readonly string[], me: string, name: NameOf, form: Form = "you"): string {
  const uniq = [...new Set(ids)];
  const parts = uniq.filter((m) => m !== me).map(name);
  if (uniq.includes(me)) parts.push(t(form));
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} ${t("and")} ${parts[parts.length - 1]}`;
}

/** who a list of offenders is, grammatically: just you, one other frog, several frogs, or several with you */
function person(ids: readonly string[], me: string): "me" | "one" | "many" | "us" {
  const uniq = [...new Set(ids)];
  if (uniq.length <= 1) return uniq[0] === me ? "me" : "one";
  return uniq.includes(me) ? "us" : "many";
}

const WHY = { me: "whyMe", one: "why", many: "whyMany", us: "whyUs" } as const;

/** the status line for the keys and shuffle phases */
export function waitingLine(phase: "keys" | "shuffle", ids: readonly string[], me: string, name: NameOf): string {
  if (phase === "shuffle") return ids.length === 1 && ids[0] === me ? t("ph.shuffleMe") : t("ph.shuffle", { who: nameList(ids, me, name) });
  return t("ph.keys", { who: nameList(ids, me, name, "youAcc") });
}

/** the one-line result of a hand: who won, or whose lock went red and what it cost */
export function verdictLine(v: Verdict, me: string, name: NameOf): string {
  if (v.kind === "cancel") {
    const p = person(v.offenders, me);
    const key = p === "me" ? "cancelledMe" : p === "one" ? "cancelled" : p === "us" ? "cancelledUs" : "cancelledMany";
    return t(key, { who: nameList(v.offenders, me, name) });
  }
  if (v.kind === "void-timeout" || v.kind === "void-audit") {
    const reason = v.faults[0]?.reason ?? "other";
    if (v.kind === "void-audit" && v.offenders[0]) {
      const o = v.offenders[0];
      const lost = -(v.delta[o] ?? 0);
      if (o === me) {
        const why = tk(`whyMe.${reason}`, {}, "whyMe.other");
        return `${t("redLockMe", { why })}. ${t("forfeitMe", { n: lost })}.`;
      }
      const why = tk(`why.${reason}`, {}, "why.other");
      return `${t("redLock", { who: name(o), why })}. ${t("forfeit", { who: name(o), n: lost })}.`;
    }
    const p = person(v.offenders, me);
    const why = tk(`${WHY[p]}.${reason}`, {}, `${WHY[p]}.other` as Key);
    return p === "me" ? t("voidedMe", { why }) : t("voided", { who: nameList(v.offenders, me, name), why });
  }
  const pots = v.payout?.pots ?? [];
  const main = pots[0];
  if (!main) return t("allGreen");
  const total = pots.reduce((a, p) => a + p.amount, 0);
  const winners = [...new Set(pots.flatMap((p) => p.winners))];
  const w = winners[0]!;
  if (v.endedBy === "showdown" && v.shown[w] && v.board.length === 5) {
    const hv = evaluate([...v.shown[w]!, ...v.board]);
    const hand = handPhrase(hv.cat, hv.ranks, "dat");
    if (winners.length > 1 && main.winners.length > 1) return t("splitWith", { who: nameList(winners, me, name, "youAcc"), n: total, hand });
    return w === me ? t("winsWithMe", { n: total, hand }) : t("winsWith", { who: name(w), n: total, hand });
  }
  return w === me ? t("winsMe", { n: total }) : t("wins", { who: name(w), n: total });
}
