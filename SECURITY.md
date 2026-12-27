# Security: what Lock & Croak guarantees and what it does not

## How the cards are hidden (`packages/cards`)

Room tables use the real jar (`apps/widget/src/jar.ts` -> `cardsJar()`), built on ristretto255 via
`@noble/curves`:

- Each frog makes a fresh key for every hand from 32 random bytes (`crypto.getRandomValues`) and posts
  `pk` with a Schnorr proof bound to (room, hand, frog, pk). Nobody can post a key it does not own,
  so no frog can steer the joint key `PK = Σ pk`.
- The deck starts as the 52 public card points. Each frog in turn shuffles it with a secret seed
  (HKDF-SHA-256 -> permutation and re-mask scalars) and re-encrypts every card under `PK`, and posts a
  SHA-256 commitment to its seed. After the shake nobody, not even the frog that shook, knows which
  card is where.
- A card opens only when every frog in the hand has added its decryption share `d = sk·C1`. Each
  share carries a Chaum-Pedersen proof bound to (room, hand, frog, position, pk, C1, d); a forged or
  replayed share is refused by every client at once. Your own share for your hole cards never leaves
  your device before the showdown.
- After the hand every frog reveals its key and seed, and every client re-runs `verifyHand`: proofs,
  keys against public keys, seeds against commitments, an exact recompute of every shuffle, every
  share against `sk·C1`, and 52 distinct valid cards. The first fault names the frog and the step.
- Every point is checked as a canonical ristretto encoding (no identity where it is not allowed);
  every scalar must be canonical and below the group order.

Practice ponds use the transparent *glass jar* from `packages/sim/src/glass.ts` (same event shapes and
rules, nothing hidden): the bots' keys live on your device anyway, and it keeps them quick.

## Guarantees

- No frog alone, nor any group short of all frogs, can see a card that is not meant for it.
- A frog that swaps or forges cards or shares is always caught at the audit; the hand is voided with
  a forfeit (what it put in plus 2 big blinds) and a ban of 3 hands, so it can see or spoil at most
  one hand and never keep winnings.

## Not covered

- Collusion outside the game (side chat, a call, sitting together).
- A compromised device or modified client leaking its own cards.
- The homeserver dropping, delaying or reordering events, or skewing `origin_server_ts`.
- Deliberate stalling (it is only penalised: check/fold, void and forfeit after a claim).
- Practice hands: bot keys live on the device.
- The audit reveals every hole card after each hand, including folded ones (that is the Bluff Gallery).
- **Digests are not signed.** The widget API gives no event signatures, so a hostile peer could
  fabricate a digest. A digest only adds events (by id) and frog profiles (newer `ts`), and bases are
  ranked by hands this client re-folded and re-audited itself, which defeats a bare fake snapshot but
  not fabricated events. Clients that saw the real events keep their own fold.
- Per-hand secrets are kept in `sessionStorage`, so a reload mid-hand can continue; closing the app
  mid-hand leads to the void-and-forfeit rule after a claim.

## Network

The widget talks to nothing but the Matrix client over postMessage. No CDN, fonts bundled, art and
sound generated in code, no analytics. Production CSP: `default-src 'none'; script-src 'self'
'wasm-unsafe-eval'; ...` (see `apps/widget/vite.config.ts`).
