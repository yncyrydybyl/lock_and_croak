import { beforeAll, describe, expect, it } from "vitest";
import type { Verdict } from "@lockcroak/sim";
import { setLang } from "../src/i18n";
import { nameList, verdictLine, waitingLine } from "../src/ui/words";

const NAMES: Record<string, string> = { "@me": "Me-name", "@pip": "Pip", "@bo": "Bo" };
const name = (m: string) => NAMES[m] ?? m;
const ME = "@me";

const base = (over: Partial<Verdict>): Verdict => ({
  hand: "h1", ts: 0, kind: "ok", void: false, seats: ["@me", "@pip", "@bo"], button: "@me", start: {}, stacks: {}, delta: {},
  offenders: [], faults: [], board: [], shown: {}, folded: [], riverAggressor: null, ...over,
} as Verdict);
const audit = (who: string) => base({ kind: "void-audit", void: true, offenders: [who], faults: [{ who, reason: "bad-shuffle" }] as unknown as Verdict["faults"], delta: { [who]: -60 } });
const timeout = (who: string[]) => base({ kind: "void-timeout", void: true, offenders: who, faults: [{ who: who[0], reason: "timeout" }] as unknown as Verdict["faults"] });
const cancel = (who: string[]) => base({ kind: "cancel", void: true, offenders: who });
const split = () => base({
  endedBy: "showdown", board: [0, 13, 27, 40, 50], shown: { "@pip": [5, 18], "@me": [6, 19] },
  payout: { returned: {}, won: {}, pots: [{ amount: 120, winners: ["@pip", "@me"] }] } as unknown as Verdict["payout"],
});

// i18n touches <html lang>; vitest runs in node
beforeAll(() => { (globalThis as { document?: unknown }).document ??= { documentElement: {} }; });

describe("sentences that name frogs, when the frog is you", () => {
  it("English: second person when it is you, never \"you's\" or a lowercase \"you\" at the start", () => {
    setLang("en");
    const all = [
      verdictLine(audit(ME), ME, name), verdictLine(timeout([ME]), ME, name), verdictLine(cancel([ME]), ME, name),
      verdictLine(timeout([ME, "@pip"]), ME, name), verdictLine(cancel([ME, "@pip"]), ME, name), verdictLine(split(), ME, name),
      waitingLine("shuffle", [ME], ME, name), waitingLine("keys", [ME, "@pip"], ME, name),
    ];
    expect(all[0]).toBe("Your lock is red: you shook the jar wrong. You lost 60 glints.");
    expect(all[1]).toBe("Hand voided: you fell asleep. Everyone else gets their glints back plus a share of your forfeit.");
    expect(all[2]).toBe("Hand cancelled: you did not put your padlock on in time. No glints moved.");
    expect(all[3]).toContain("Hand voided: Pip and you fell asleep.");
    expect(all[4]).toContain("Pip and you did not put your padlocks on");
    expect(all[5]).toMatch(/^Split pot: 120 for Pip and you, with .+\.$/);
    expect(all[6]).toBe("You are shaking the jar…");
    expect(all[7]).toBe("Padlocks on… waiting for Pip and you");
    for (const s of all) { expect(s).not.toMatch(/you's|you is|you wins|Me-name/); expect(s).not.toMatch(/^you/); }
  });

  it("English: other frogs stay in the third person", () => {
    setLang("en");
    expect(verdictLine(audit("@pip"), ME, name)).toBe("Pip's lock is red: shook the jar wrong. Pip lost 60 glints.");
    expect(verdictLine(timeout(["@pip", "@bo"]), ME, name)).toContain("Hand voided: Pip and Bo fell asleep.");
    expect(waitingLine("shuffle", ["@pip"], ME, name)).toBe("Pip is shaking the jar…");
  });

  it("German: du-forms with the right verb and case", () => {
    setLang("de");
    expect(verdictLine(audit(ME), ME, name)).toBe("Dein Schloss ist rot: du hast das Glas falsch geschüttelt. Du hast 60 Glitzer verloren.");
    expect(verdictLine(timeout([ME]), ME, name)).toMatch(/^Runde ungültig: du bist eingeschlafen\./);
    expect(verdictLine(cancel([ME]), ME, name)).toMatch(/^Runde abgebrochen: du hast dein Schloss nicht rechtzeitig angebracht\./);
    expect(verdictLine(timeout([ME, "@pip"]), ME, name)).toMatch(/^Runde ungültig: Pip und du seid eingeschlafen\./);
    expect(verdictLine(cancel([ME, "@pip"]), ME, name)).toMatch(/^Runde abgebrochen: Pip und du habt eure Schlösser/);
    expect(verdictLine(split(), ME, name)).toMatch(/^Geteilter Topf: 120 für Pip und dich, mit .+\.$/);
    expect(waitingLine("keys", [ME], ME, name)).toBe("Schlösser dran… wir warten auf dich");
    expect(waitingLine("shuffle", [ME], ME, name)).toBe("Du schüttelst das Glas…");
    expect(verdictLine(audit("@pip"), ME, name)).toBe("Das Schloss von Pip ist rot: hat das Glas falsch geschüttelt. Pip hat 60 Glitzer verloren.");
    expect(verdictLine(timeout(["@pip", "@bo"]), ME, name)).toMatch(/^Runde ungültig: Pip und Bo sind eingeschlafen\./);
    setLang("en");
  });

  it("lists put you last and join with and/und", () => {
    setLang("en");
    expect(nameList(["@me", "@pip", "@bo"], ME, name)).toBe("Pip, Bo and you");
    expect(nameList(["@pip"], ME, name)).toBe("Pip");
  });
});
