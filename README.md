# Lock & Croak 🐸🔒

Texas Hold'em with play pebbles ("glints") for a Matrix room, on a moonlit pond where nobody deals
and nobody can peek. Design: [`docs/GAME.md`](docs/GAME.md). Built per the Marcade game playbook,
in the shape of Sorting Socks.

## Layout

```
packages/cards/   @lockcroak/cards: the real jar on ristretto255 (@noble/curves), no DOM, no Math.random
  src/group.ts        strict point/scalar encodings (base64url, canonical, no identity)
  src/hash.ts         domain-separated Fiat-Shamir, nonces, hash-to-ristretto
  src/deck.ts         the 52 card points and the reverse table
  src/keys.ts         per-hand keys, Schnorr proof of knowledge, joint key
  src/elgamal.ts      mask / remask / unmask
  src/shuffle.ts      HKDF seed -> permutation + re-mask scalars, commitment
  src/share.ts        decryption shares with Chaum-Pedersen proofs
  src/verify.ts       verifyHand: the audit after every hand
  src/protocol.ts     CardsProtocol + CardsFrog (the Protocol / FrogClient seam)
packages/sim/     @lockcroak/sim: pure TS game logic (no DOM, no clock, no Math.random)
  src/cards.ts        card ids 0..51
  src/evaluator.ts    5-7 card hand evaluator (exhaustive check: npm run exhaustive)
  src/poker.ts        no-limit betting: blinds, min-raise, short all-in reopen rule
  src/pots.ts         side pots, uncalled glints, odd glints from left of the button
  src/parse.ts        validation of every io.lock_and_croak.* event
  src/protocol.ts     the seam to the card cryptography (packages/cards)
  src/glass.ts        GlassProtocol: a transparent stand-in for tests and practice (hides nothing)
  src/table.ts        the table fold: event chain -> seats, hands, timeouts, voids, forfeits, verdicts
  src/driver.ts       what a frog must post next (keys, shuffles, shares, acts, reveals, claims)
  src/digest.ts       hello + digest for late joiners and reloads, cache re-basing
  src/progress.ts     frog profile, XP and levels, unlocks, practice ponds and stars
  src/medals.ts       the ten medals
  src/gallery.ts      Bluff Gallery detection
  src/bots.ts         frog bots (seeded Monte Carlo equity, 5 tiers)
  src/practice.ts     bot moves for the practice ponds
apps/widget/      @lockcroak/widget (Vite + PixiJS v8 + matrix-widget-api)
  CAPABILITIES.md     widget URL and every capability (kept in step by a test)
  src/main.ts         entry: the room connects synchronously at module load
  src/net/room.ts     Room: MatrixRoom (widget API, 429 backoff), LocalRoom (tabs), MemoryRoom (practice)
  src/net/capabilities.ts  the one capability list
  src/net/marcade.ts  io.marcade.medal / io.marcade.progress
  src/state.ts        Store: chain fold, races by (ts, id), credit + medals, hello + digest, local cache
  src/proto.ts        my client duties: key, shuffle, shares, reveal (automatic), claims, hand secrets
  src/practice.ts     practice ponds on a MemoryRoom with bots
  src/jar.ts          the crypto seam: cardsJar() for rooms, glassJar() for practice and tests
  src/render/         pond.ts (Pixi scene, springs, effects), art.ts (all drawing), scene.ts (diffs)
  src/audio/engine.ts WebAudio clips rendered once with OfflineAudioContext
  src/ui/             app.ts (screens, HUD, sheets), fullscreen.ts, svg.ts, styles.css
  src/i18n.ts         EN/DE, typed (a missing German key fails tsc)
  test/               room layer tests (hub.ts = an in-memory homeserver for several clients)
tools/            exhaustive.ts (all 133,784,560 seven-card hands)
e2e/              standalone Playwright: local (3 tabs, evil tab, closed tab, heads-up + reload), practice,
                  sizes (380x700 / 1280x720, EN + DE), element (real Element plain + E2EE, LC_ELEMENT=1)
```

## Play locally

```
npm run dev          # http://localhost:5176/?mode=local
```

Open two or three tabs with `?mode=local&name=A`, `&name=B`, `&name=C` (one browser profile: they
share a BroadcastChannel and a localStorage log). Dev builds only: `&clock=+90s` shifts the clock to
test timeouts and claims, `&dev=evil-shuffle` (or `evil-sk`, `evil-seed`, `evil-share`, `evil-key`)
makes that tab cheat so you can watch the audit catch it.

Room tables hide the cards with packages/cards; practice ponds use the transparent glass jar (the bots
live on your device anyway). See SECURITY.md.

## Commands

```
npm install
npm test             # vitest (set EXHAUSTIVE=1 to include the 7-card count, ~90 s)
npm run typecheck
npm run exhaustive   # the 7-card category count
npm run build -w @lockcroak/widget
cd e2e && npm install && npx playwright test   # starts its own dev server, screenshots in e2e/results/
```
