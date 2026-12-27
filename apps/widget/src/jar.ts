/**
 * The seam to the card cryptography. The table fold and the client duties only see a Protocol and
 * a FrogClient (packages/sim/src/protocol.ts).
 *
 * Room tables use the real jar from packages/cards (ristretto255, Schnorr, Chaum-Pedersen,
 * commit-and-reveal shuffle audit): a card opens only when every frog in the hand added its share.
 * Practice ponds and tests use the GLASS jar from packages/sim (same event shapes, same rules, but it
 * hides nothing): bot keys live on this device anyway, and it keeps the bots fast.
 *
 * Per-hand secrets: 32 random bytes from crypto.getRandomValues (never in the sim), kept in
 * sessionStorage so a reload mid-hand continues the same hand.
 */
import { CardsFrog, CardsProtocol } from "@lockcroak/cards";
import { type Evil, type FrogClient, GlassFrog, GlassProtocol, memoProtocol, type Protocol } from "@lockcroak/sim";

export interface Jar {
  /** true for the real jar: cards are really hidden */
  readonly real: boolean;
  readonly protocol: Protocol;
  client(mxid: string, secret: string, evil?: Evil): FrogClient;
}

/** the real jar for room play */
export function cardsJar(): Jar {
  return {
    real: true,
    protocol: memoProtocol(new CardsProtocol()),
    client: (mxid, secret, evil = "none") => new CardsFrog(mxid, secret, evil),
  };
}

/** the transparent jar for practice ponds and tests */
export function glassJar(): Jar {
  return {
    real: false,
    protocol: memoProtocol(new GlassProtocol()),
    client: (mxid, secret, evil = "none") => new GlassFrog(mxid, secret, evil),
  };
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** a fresh 32-byte secret as base64url, from the platform's CSPRNG */
export function freshSecret(rand: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return [...rand(32)].map((b) => B64[b & 63]).join("");
}
