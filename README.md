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
apps/widget/      @lockcroak/widget (Vite + PixiJS + matrix-widget-api); scaffold only so far
tools/            exhaustive.ts (all 133,784,560 seven-card hands)
```

## Commands

```
npm install
npm test             # vitest (set EXHAUSTIVE=1 to include the 7-card count, ~90 s)
npm run typecheck
npm run exhaustive   # the 7-card category count
npm run build -w @lockcroak/widget
```
