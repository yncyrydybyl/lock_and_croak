/**
 * The real jar: Protocol (what every client checks) and FrogClient (what one frog posts) on
 * ristretto255. Same shapes as the glass jar in packages/sim, but the cards are hidden: a card opens
 * only when every frog in the hand has added its share, and every step can be audited afterwards.
 *
 * Per-hand secrets come in from outside (`secret`, 32 random bytes from crypto.getRandomValues in the
 * widget); everything else derives from it deterministically, so a reload continues the same hand.
 * `evil` makes a frog cheat in the ways the audit must catch (tests and the dev-only evil flag).
 */
import type { AuditResult, Card, Ct, Evil, FrogClient, HandCtx, Protocol, ShareItem, Transcript } from "@lockcroak/sim";
import { cardOf, cardPoints, openDeck } from "./deck";
import { unmask } from "./elgamal";
import { decodePt, encodePt, encodeSc, G, mulSecret } from "./group";
import { deriveScalar } from "./hash";
import { aggregateKeys, keygen, proveKey, verifyKey } from "./keys";
import { computeShare, decodeShares, verifyShare } from "./share";
import { applyShuffle, commitOf, decodeDeck, encodeDeck, seedOf, shuffleParams } from "./shuffle";
import { verifyHand } from "./verify";

export class CardsProtocol implements Protocol {
  initialDeck(): Ct[] {
    return openDeck();
  }
  checkKey(ctx: HandCtx, mxid: string, pk: string, proof: { R: string; z: string }): boolean {
    return verifyKey(ctx, mxid, pk, proof);
  }
  /** every point valid and no C1 left at the identity (that would leave a card unmasked) */
  checkDeck(_ctx: HandCtx, _mxid: string, deck: readonly Ct[]): boolean {
    return decodeDeck(deck) !== null;
  }
  checkShare(ctx: HandCtx, mxid: string, pk: string, ct: Ct, share: ShareItem): boolean {
    return verifyShare(ctx, mxid, pk, ct[0], share);
  }
  open(ctx: HandCtx, ct: Ct, ds: readonly string[]): Card | null {
    if (ds.length !== ctx.seats.length) return null;
    const C1 = decodePt(ct[0]), C2 = decodePt(ct[1]), D = decodeShares(ds);
    if (!C1 || !C2 || !D) return null;
    return cardOf(unmask([C1, C2], D));
  }
  audit(t: Transcript): AuditResult {
    return verifyHand(t);
  }
}

export class CardsFrog implements FrogClient {
  constructor(
    readonly mxid: string,
    readonly secret: string,
    readonly evil: Evil = "none",
  ) {}
  sk(hand: string): bigint {
    return keygen(this.secret, hand);
  }
  seed(hand: string): string {
    return seedOf(this.secret, hand);
  }
  key(ctx: HandCtx) {
    const k = proveKey(ctx, this.mxid, this.sk(ctx.hand));
    if (this.evil === "key") k.proof.z = encodeSc(deriveScalar("forged", this.secret));
    return k;
  }
  shuffle(ctx: HandCtx, deckIn: readonly Ct[]) {
    const PK = ctx.pks ? aggregateKeys(ctx.pks) : null;
    if (!PK) throw new Error("shuffle before every key is in");
    const seed = this.seed(ctx.hand);
    const p = shuffleParams(ctx.hand, this.mxid, seed)!;
    const input = decodeDeck(deckIn, true);
    if (!input) throw new Error("bad deck");
    const out = applyShuffle(input, p, PK, true);
    if (this.evil === "shuffle") {
      // stack the jar: a fresh ace of spades in the first slot
      const s = deriveScalar("evil", this.secret, ctx.hand);
      out[0] = [mulSecret(G, s), cardPoints()[3 * 13 + 12]!.add(mulSecret(PK, s))];
    }
    return { deck: encodeDeck(out), commit: commitOf(ctx.hand, this.mxid, seed) };
  }
  shares(ctx: HandCtx, deck: readonly Ct[], positions: readonly number[]): ShareItem[] {
    const sk = this.sk(ctx.hand);
    return positions.map((k) => {
      const s = computeShare(ctx, this.mxid, k, sk, deck[k]![0]);
      if (this.evil !== "share") return s;
      // a wrong d with a proof made for the wrong key: the check or the audit catches it
      return computeShare(ctx, this.mxid, k, deriveScalar("wrong", this.secret, ctx.hand), deck[k]![0]);
    });
  }
  reveal(ctx: HandCtx) {
    return {
      sk: this.evil === "sk" ? encodeSc(deriveScalar("not-my-key", this.secret)) : encodeSc(this.sk(ctx.hand)),
      seed: this.evil === "seed" ? seedOf("other-seed|" + this.secret, ctx.hand) : this.seed(ctx.hand),
    };
  }
  /** own hole card: C2 - Σ other frogs' d - my own d (my d never leaves this device before the showdown) */
  peek(ctx: HandCtx, deck: readonly Ct[], k: number, otherDs: readonly string[]): Card | null {
    const C1 = decodePt(deck[k]?.[0]), C2 = decodePt(deck[k]?.[1]), D = decodeShares(otherDs);
    if (!C1 || !C2 || !D) return null;
    return cardOf(unmask([C1, C2], [...D, mulSecret(C1, this.sk(ctx.hand))]));
  }
}

export const pkString = (sk: bigint) => encodePt(mulSecret(G, sk));
