/**
 * Pots: side pots from the hand's total contributions, and the payout with odd glints.
 *
 * - Uncalled glints (the part of the biggest contribution that nobody matched) go back first.
 * - Pots are layers of the contribution amounts in ascending order; a layer is won by the best
 *   hand among the not-folded frogs that put in at least that much. Layers with the same eligible
 *   frogs are merged.
 * - Split pots share equally; odd glints go one at a time to the winners in seat order starting
 *   left of the button (= deal order index 0).
 */
export interface Contribution {
  id: string;
  total: number;
  folded: boolean;
}

export interface Pot {
  amount: number;
  eligible: string[];
}

export interface PotResult {
  amount: number;
  eligible: string[];
  winners: string[];
  /** glints each winner got from this pot */
  shares: Record<string, number>;
}

export interface Payout {
  /** uncalled glints returned before the pots were built */
  returned: Record<string, number>;
  pots: PotResult[];
  /** total glints each frog takes back from the table (returned + won) */
  won: Record<string, number>;
}

/** Return the uncalled part of the top contribution. Mutates nothing; gives new totals. */
export function uncalled(cs: readonly Contribution[]): { totals: Contribution[]; returned: Record<string, number> } {
  const totals = cs.map((c) => ({ ...c }));
  const returned: Record<string, number> = {};
  if (totals.length === 0) return { totals, returned };
  const sorted = totals.slice().sort((a, b) => b.total - a.total);
  const top = sorted[0]!;
  const second = sorted[1]?.total ?? 0;
  if (top.total > second) {
    returned[top.id] = top.total - second;
    top.total = second;
  }
  return { totals, returned };
}

/** Pots from totals (call after uncalled()). `order` is deal order, used to keep eligibles sorted. */
export function buildPots(cs: readonly Contribution[], order: readonly string[]): Pot[] {
  const levels = [...new Set(cs.filter((c) => c.total > 0).map((c) => c.total))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  const idx = (id: string) => order.indexOf(id);
  for (const lv of levels) {
    let amount = 0;
    for (const c of cs) amount += Math.max(0, Math.min(c.total, lv) - prev);
    const eligible = cs
      .filter((c) => !c.folded && c.total >= lv)
      .map((c) => c.id)
      .sort((a, b) => idx(a) - idx(b));
    prev = lv;
    if (amount === 0) continue;
    const last = pots[pots.length - 1];
    if (eligible.length === 0) {
      // only folded frogs reached this layer: it joins the previous pot (or waits for the next one)
      if (last) last.amount += amount;
      else pots.push({ amount, eligible: [] });
      continue;
    }
    if (last && (last.eligible.length === 0 || sameSet(last.eligible, eligible))) {
      last.amount += amount;
      last.eligible = eligible;
    } else pots.push({ amount, eligible });
  }
  return pots;
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Pay the pots. `scores` holds the hand score of every frog that reached the showdown (a missing
 * score never wins); with a single not-folded frog, it wins everything without scores.
 */
export function payout(cs: readonly Contribution[], order: readonly string[], scores: Record<string, number>): Payout {
  const { totals, returned } = uncalled(cs);
  const pots = buildPots(totals, order);
  const won: Record<string, number> = { ...returned };
  const out: PotResult[] = [];
  const idx = (id: string) => order.indexOf(id);
  for (const p of pots) {
    let winners: string[];
    if (p.eligible.length === 1) winners = [p.eligible[0]!];
    else {
      const best = Math.max(...p.eligible.map((id) => scores[id] ?? -1));
      winners = p.eligible.filter((id) => (scores[id] ?? -1) === best);
    }
    winners.sort((a, b) => idx(a) - idx(b));
    const shares: Record<string, number> = {};
    if (winners.length > 0) {
      const each = Math.floor(p.amount / winners.length);
      let odd = p.amount - each * winners.length;
      for (const w of winners) {
        shares[w] = each + (odd > 0 ? 1 : 0);
        if (odd > 0) odd--;
        won[w] = (won[w] ?? 0) + shares[w]!;
      }
    }
    out.push({ amount: p.amount, eligible: p.eligible, winners, shares });
  }
  return { returned, pots: out, won };
}
