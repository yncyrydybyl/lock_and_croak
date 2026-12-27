/**
 * The pond tells all: verifyHand re-checks a finished hand from its public transcript plus the
 * revealed keys and seeds. Pure, no DOM. Faults come in chain order (keys, shuffles in deal order,
 * revealed keys, shares), so the first one names the frog that failed.
 */
import type { AuditResult, Card, Fault, Transcript } from "@lockcroak/sim";
import { cardOf, openDeck } from "./deck";
import { type CtP } from "./elgamal";
import { decodeSc, G, mulPublic, O, type Pt } from "./group";
import { aggregateKeys, verifyKey } from "./keys";
import { verifyShare } from "./share";
import { applyShuffle, commitOf, decodeDeck, shuffleParams } from "./shuffle";
import { decodePt } from "./group";

export function verifyHand(t: Transcript): AuditResult {
  const faults: Fault[] = [];
  const ctx = { room: t.room, hand: t.hand };
  const pk: Record<string, string> = {};
  for (const k of t.keys) {
    pk[k.mxid] = k.pk;
    if (!verifyKey(ctx, k.mxid, k.pk, k.proof)) faults.push({ mxid: k.mxid, step: "key", reason: "bad-key" });
  }
  const allKeys = t.seats.every((m) => pk[m]);
  const PK = allKeys ? aggregateKeys(t.seats.map((m) => pk[m]!)) : null;
  const rev: Record<string, { sk: string; seed: string }> = {};
  for (const r of t.reveals) rev[r.mxid] = r;

  // shuffles: commitment, then the exact recompute from the revealed seed
  let deck: CtP[] | null = decodeDeck(openDeck(), true);
  for (const s of t.shuffles) {
    const posted = decodeDeck(s.deck);
    const r = rev[s.mxid];
    if (!posted) faults.push({ mxid: s.mxid, step: "shuffle", reason: "bad-card" });
    else if (!r) faults.push({ mxid: s.mxid, step: "reveal", reason: "missing" });
    else if (commitOf(t.hand, s.mxid, r.seed) !== s.commit) faults.push({ mxid: s.mxid, step: "shuffle", reason: "bad-seed" });
    else if (deck && PK) {
      const p = shuffleParams(t.hand, s.mxid, r.seed);
      const want = p ? applyShuffle(deck, p, PK, false) : null;
      if (!want || want.some((ct, i) => !ct[0].equals(posted[i]![0]) || !ct[1].equals(posted[i]![1])))
        faults.push({ mxid: s.mxid, step: "shuffle", reason: "bad-shuffle" });
    }
    deck = posted;
  }

  // revealed keys must match the posted public keys
  const sk: Record<string, bigint> = {};
  for (const m of t.seats) {
    const r = rev[m];
    if (!r) continue;
    const x = decodeSc(r.sk);
    const P = pk[m] ? decodePt(pk[m]) : null;
    if (x === null || x === 0n || !P || !mulPublic(G, x).equals(P)) faults.push({ mxid: m, step: "reveal", reason: "bad-key" });
    else sk[m] = x;
  }

  // shares: the proof, and d = sk·C1 once sk is known
  const shareAt = new Map<string, Pt>();
  for (const sh of t.shares) {
    for (const s of sh.shares) {
      const ct = deck?.[s.k];
      const c1 = t.shuffles[t.shuffles.length - 1]?.deck[s.k]?.[0];
      const D = decodePt(s.d);
      const okProof = !!ct && !!c1 && !!pk[sh.mxid] && verifyShare(ctx, sh.mxid, pk[sh.mxid]!, c1, s);
      const x = sk[sh.mxid];
      if (!okProof || !D || (x !== undefined && !mulPublic(ct![0], x).equals(D))) {
        faults.push({ mxid: sh.mxid, step: "share", reason: "bad-share" });
        break;
      }
      shareAt.set(`${sh.mxid}|${s.k}`, D);
    }
  }

  // open the final deck with every revealed key (or the frog's posted share where its key is missing)
  let cards: (Card | null)[] | undefined;
  if (deck) {
    const total = t.seats.reduce((a, m) => (sk[m] !== undefined ? a + sk[m]! : a), 0n);
    const missing = t.seats.filter((m) => sk[m] === undefined);
    cards = deck.map((ct, k) => {
      let d = total === 0n ? O : mulPublic(ct[0], total);
      for (const m of missing) {
        const s = shareAt.get(`${m}|${k}`);
        if (!s) return null;
        d = d.add(s);
      }
      return cardOf(ct[1].subtract(d));
    });
    const allOpen = missing.length === 0;
    if (faults.length === 0 && allOpen && (cards.some((c) => c === null) || new Set(cards).size !== 52))
      faults.push({ mxid: t.shuffles[t.shuffles.length - 1]?.mxid ?? t.seats[0]!, step: "shuffle", reason: "bad-card" });
  }
  return { ok: faults.length === 0, faults, ...(cards ? { cards } : {}) };
}
