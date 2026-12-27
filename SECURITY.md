# Security: what Lock & Croak guarantees and what it does not

## Current state (v0.1 in progress)

**The cards are not hidden yet.** `packages/cards` (ristretto255, Schnorr proofs, Chaum-Pedersen
decryption shares, HKDF shuffle with commit-and-reveal audit) is not written. Until it is, every table
(room and practice) uses the *glass jar* from `packages/sim/src/glass.ts`: the same event shapes, the
same fold, timeouts, audit flow and penalties, but every card id sits in plain sight in each
ciphertext and its "proofs" are hashes anyone can forge. The widget shows a "test jar" note on the
home screen, on the table and in the audit sheet (`apps/widget/src/jar.ts`, `jar.real === false`).
Swapping in the real protocol is that one file.

## Design goals (GAME.md §6.2, §10), once packages/cards is in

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
