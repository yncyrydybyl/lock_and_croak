/**
 * Frog bots for the practice ponds: a pure policy of (what the bot can see, tier, seeded rng).
 * They see only their own hole cards, the board and the betting, like a player. Tiers 0..4 go from
 * "easy" (calls a lot, rarely raises) to "sharp" (pot odds, value bets, some bluffs).
 */
import { type Card, DECK } from "./cards";
import { score } from "./evaluator";
import { type Action, type BetState, legal } from "./poker";
import type { Rng } from "./rng";

export interface BotView {
  me: string;
  hole: Card[];
  board: Card[];
  bet: BetState;
}

export const TIERS = 5;
const SAMPLES = [40, 80, 140, 220, 320];
const BLUFF = [0, 0.02, 0.05, 0.09, 0.13];
const SLOPPY = [0.25, 0.15, 0.08, 0.04, 0.02];

/** Monte Carlo share of the pot (wins + split shares) against `opponents` random hands */
export function equity(hole: readonly Card[], board: readonly Card[], opponents: number, samples: number, rng: Rng): number {
  if (opponents <= 0) return 1;
  const used = new Set<Card>([...hole, ...board]);
  const rest = DECK.filter((c) => !used.has(c));
  let got = 0;
  const pool = rest.slice();
  for (let s = 0; s < samples; s++) {
    // partial Fisher-Yates for the cards this sample needs
    const need = 5 - board.length + 2 * opponents;
    for (let i = 0; i < need; i++) {
      const j = i + rng.int(pool.length - i);
      const t = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = t;
    }
    const b = [...board, ...pool.slice(0, 5 - board.length)];
    const mine = score([...hole, ...b]);
    let best = true;
    let ties = 1;
    for (let o = 0; o < opponents; o++) {
      const off = 5 - board.length + 2 * o;
      const theirs = score([pool[off]!, pool[off + 1]!, ...b]);
      if (theirs > mine) {
        best = false;
        break;
      }
      if (theirs === mine) ties++;
    }
    if (best) got += 1 / ties;
  }
  return got / samples;
}

const pot = (b: BetState) => b.seats.reduce((a, s) => a + s.total, 0);

export function botAction(v: BotView, tier: number, rng: Rng): Action {
  const lg = legal(v.bet);
  if (!lg) return { a: "check" };
  const t = Math.max(0, Math.min(TIERS - 1, tier));
  const opp = v.bet.seats.filter((s) => !s.folded && s.id !== v.me).length;
  let eq = equity(v.hole, v.board, opp, SAMPLES[t]!, rng);
  // sloppy reads at low tiers
  eq = Math.min(1, Math.max(0, eq + (rng.next() - 0.5) * SLOPPY[t]! * 2));
  const p = pot(v.bet);
  const call = lg.call;
  const odds = call > 0 ? call / (p + call) : 0;
  const fairShare = 1 / (opp + 1);
  const sizeTo = (frac: number): Action | null => {
    if (!lg.raise) return null;
    const base = lg.raise.kind === "bet" ? 0 : v.bet.toCall;
    const want = Math.round(base + Math.max(v.bet.blinds[1], p * frac));
    const to = Math.max(lg.raise.min, Math.min(lg.raise.max, want));
    return { a: lg.raise.kind, to };
  };

  // monsters: raise big or shove
  if (eq > 0.85 - t * 0.02 && t >= 1) {
    if (lg.allin && rng.next() < 0.25 + 0.1 * t) return { a: "allin" };
    const r = sizeTo(1);
    if (r) return r;
  }
  // value
  if (eq > Math.max(0.55, fairShare * 1.6) && rng.next() < 0.35 + 0.12 * t) {
    const r = sizeTo(t >= 3 ? 0.66 : 0.5);
    if (r) return r;
  }
  // bluffs when it is checked to us late in the hand
  if (call === 0 && v.bet.street >= 2 && rng.next() < BLUFF[t]!) {
    const r = sizeTo(0.6);
    if (r) return r;
  }
  if (lg.check) return { a: "check" };
  // tier 0 calls almost anything small
  if (t === 0) return rng.next() < 0.85 || call <= v.bet.blinds[1] * 2 ? { a: "call" } : { a: "fold" };
  if (eq >= odds * (1.15 - t * 0.04)) return { a: "call" };
  return { a: "fold" };
}
