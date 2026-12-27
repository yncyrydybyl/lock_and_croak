# Lock & Croak 🐸🔒

Texas Hold'em with play pebbles ("glints") for a Matrix room, on a moonlit pond where nobody deals
and nobody can peek. Design: [`docs/GAME.md`](docs/GAME.md). Built per the Marcade game playbook,
in the shape of Sorting Socks.

## Layout

```
packages/sim/     @lockcroak/sim: pure TS game logic (no DOM, no clock, no Math.random)
  src/cards.ts        card ids 0..51
  src/evaluator.ts    5-7 card hand evaluator (exhaustive check: npm run exhaustive)
  src/poker.ts        no-limit betting: blinds, min-raise, short all-in reopen rule
  src/pots.ts         side pots, uncalled glints, odd glints from left of the button
  src/parse.ts        validation of every io.lock_and_croak.* event
  src/protocol.ts     the seam to the card cryptography (packages/cards, next step)
  src/glass.ts        GlassProtocol: a transparent stand-in for tests (hides nothing)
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
  src/jar.ts          the crypto seam (glass jar until packages/cards exists)
  src/render/         pond.ts (Pixi scene, springs, effects), art.ts (all drawing), scene.ts (diffs)
  src/audio/engine.ts WebAudio clips rendered once with OfflineAudioContext
  src/ui/             app.ts (screens, HUD, sheets), fullscreen.ts, svg.ts, styles.css
  src/i18n.ts         EN/DE, typed (a missing German key fails tsc)
  test/               room layer tests (hub.ts = an in-memory homeserver for several clients)
tools/            exhaustive.ts (all 133,784,560 seven-card hands)
```

## Play locally

```
npm run dev          # http://localhost:5176/?mode=local
```

Open two or three tabs with `?mode=local&name=A`, `&name=B`, `&name=C` (one browser profile: they
share a BroadcastChannel and a localStorage log). Dev builds only: `&clock=+90s` shifts the clock to
test timeouts and claims, `&dev=evil-shuffle` (or `evil-sk`, `evil-seed`, `evil-share`, `evil-key`)
makes that tab cheat so you can watch the audit catch it.

**Test jar:** packages/cards (the real cryptography) is not written yet, so every table uses the
transparent glass protocol from packages/sim and the UI says so. See SECURITY.md.

## Commands

```
npm install
npm test             # vitest (set EXHAUSTIVE=1 to include the 7-card count, ~90 s)
npm run typecheck
npm run exhaustive   # the 7-card category count
npm run build -w @lockcroak/widget
```
