/**
 * The seam to the card cryptography. The table fold and the client duties only see a Protocol and
 * a FrogClient (packages/sim/src/protocol.ts).
 *
 * packages/cards (ristretto255, Schnorr, Chaum-Pedersen, commit-and-reveal shuffle audit) is not
 * written yet, so for now every table uses the GLASS jar from packages/sim: same event shapes, same
 * rules, same audit flow, but it HIDES NOTHING. The UI says so on the table ("test jar"), and
 * `jar.real` is false. Swapping in packages/cards is this one file.
 *
 * Per-hand secrets: 32 random bytes from crypto.getRandomValues (never in the sim), kept in
 * sessionStorage so a reload mid-hand continues the same hand.
 */
import { type Evil, type FrogClient, GlassFrog, GlassProtocol, memoProtocol, type Protocol } from "@lockcroak/sim";

export interface Jar {
  /** true once packages/cards is in: cards are really hidden */
  readonly real: boolean;
  readonly protocol: Protocol;
  client(mxid: string, secret: string, evil?: Evil): FrogClient;
}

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
