# Lock & Croak (DE: Schloss & Quak): cabinet report

Date: 2026-12-28. Game commit pinned in the cabinet: `0ccd282f28bd24d427e079e0fcf69bc478439223`.

## What the game is

Texas Hold'em with play money ("glints", worth nothing, refilled daily) for a Matrix room, on a moonlit
pond. Each player is a little frog with a coloured padlock. Nobody deals and nobody can peek: the deck sits
in a glass jar, every frog locks and shakes it (a mental-poker shuffle), a card turns face up only when every
frog turns its key, and after each hand "the pond tells all": every shake and key turn is checked and each
lock glows green or red. 2-6 frogs per table, one table per room, a hand takes 1-4 minutes and the table can
sit idle for days. Alone, you play 8 practice ponds against 1-5 frog bots on your own device (levels and
stars for the Marcade app). Six medals go through `io.marcade.medal` / `io.marcade.progress`.

For families, friend groups, kids 10+ and adults with no tech knowledge, in English and German ("du").
Original name, characters, art (PixiJS + canvas, drawn in code) and sound (WebAudio). Fonts are bundled
(`@fontsource` Fredoka + Nunito). The widget talks only to the Matrix widget API: no CDN, no analytics.
Design: `docs/GAME.md`. Capabilities: `apps/widget/CAPABILITIES.md`.

## What was put into the cabinet (left uncommitted, for the owner to review)

`/home/t/projects/marcade/marcade-cabinet`:

- `games/lock_and_croak/game.json`: valid against `docs/specs/game-manifest.schema.json` (checked with
  python `jsonschema`), namespace `lock_and_croak`, widget `https://lock-and-croak.widgets.datanauten.de/`
  (placeholder host), colours `#7cc576` on `#1f3b4d`, 2-6 players, `rooms.encrypted: true`, the one
  state type `io.lock_and_croak.frog`, the 11 timeline types, notification
  `io.lock_and_croak.hand` / `sender != me` / "{sender} opened a new hand 🐸",
  `bundle.git` = `https://github.com/yncyrydybyl/lock_and_croak.git` (a **TODO value**: that repo does not
  exist yet), `bundle.rev` = the commit above, `workspace` `@lockcroak/widget`, `dist` `apps/widget/dist`.
- `games/lock_and_croak/icon.svg` (new, hand-drawn: a frog face peeking over a padlock, moon behind) and
  `icon.png` (512 px, rendered from the SVG with ImageMagick/librsvg).
- `provisioner/test/rooms.test.ts`: the registry test lists the new id and checks its namespace and state type.
- `docs/specs/game-manifest.md` (new column in the games table) and `docs/build-apks.md` (matrix list).

`/home/t/projects/marcade/marcade-cabinet-android` (branch `feature/marcade-cabinet-games`):

- `marcade/games/lock_and_croak/game.json` (byte-identical copy), `icon.svg`,
  `res/drawable/ic_marcade_game_foreground.xml` (108dp vector made from the SVG, art in the 66dp safe zone),
  `res/values/marcade_game_colors.xml` (`#1F3B4D`), the four launcher XMLs copied unchanged from `sorting_socks`.
- `marcade/apps/marcade/app.json`: `lock_and_croak` added to `games` (also in the git-ignored
  `marcade/apps/localtest/app.json`).
- `.github/workflows/marcade-apk.yml`: single-game matrix entry `lock_and_croak`, the id added to the
  `marcade` entry's games, and the env line `GAME_DEPLOY_KEY_LOCK_AND_CROAK` (only needed if the repo is private).

Not listed in `capabilities` on purpose: the optional `io.element.widgets.layout#` send/receive pair the
widget asks for only inside Element Web (to maximise itself). No other game lists it, and listing a
`send.state_event` type would set that type to power level 0 in groups.

## What was tested and how

| Test | How | Result |
|---|---|---|
| Unit tests | `npx vitest run` in the game repo | 149 passed, 1 skipped |
| Typecheck + build | `npm run build` (tsc + vite) | dist builds offline |
| Manifest | `jsonschema` against the spec schema; provisioner `npx vitest run` (loads the real `games/` dir, checks namespaces) | valid; 54/54 passed |
| Marcade app APK | `./gradlew :app:assembleFdroidDebug -Pmarcade.app=marcade -Pmarcade.widgetDist.sorting_socks=… -Pmarcade.widgetDist.antastic=… -Pmarcade.widgetDist.lock_and_croak=apps/widget/dist` | BUILD SUCCESSFUL; the APK holds `assets/marcade_widget/{sorting_socks,antastic,lock_and_croak}/` and `res/drawable/ic_marcade_game_lock_and_croak.xml` |
| Lint | `./gradlew :app:lintVitalFdroidRelease` with the same flags | BUILD SUCCESSFUL |
| On the emulator (`emulator-5554`, element_test, already running) | Installed as the **localtest** variant (`store.marcade.app.localtest`, same flags) so the `store.marcade.app` build another session had just installed and was using stays untouched | The shelf shows the Lock & Croak card with its icon (`e2e/results/apk-01-launch.png`, `apk-02-shelf.png`); the game home opens with name and tagline (`apk-03-game-card.png`) |
| One round inside the APK | Tapped Play ("Your own board") twice | **Blocked by the server**: `M_UNKNOWN 503 "Unable to introspect the access token"` from `matrix.marcade.app` (`apk-04-play.png`, `apk-05-play-retry.png`). `/_matrix/client/versions` answers 200, so Synapse is up, but every authenticated call fails token introspection: the auth service (MAS) is failing. Not a game problem |
| One round of the same dist on the same emulator | Chrome on the emulator, `http://10.0.2.2:4199/?mode=local&name=Bea` (the dist served from the host), Practice pond 1 vs 1 bot | Hands 1-4 played to the audit (`apk-06…apk-11`). EN result line: "Pip wins 40 with a flush, ace high. You had three sevens. Every lock is green. Fair hand!" DE: "Pip gewinnt 80 mit einem Paar Damen. Du hattest ein Paar Sechsen. Alle Schlösser sind grün. Faire Runde!" |
| QA issue "seated frog on home" | `npx playwright test tests/local.spec.ts -g "seated frog on the home screen"` (added with the fix) | passed |
| Re-run after the hosting setup (2026-12-28) | `npm run typecheck`; `npx vitest run`; `npm run build -w @lockcroak/widget`; `cd e2e && npx tsc -p . && LC_PORT=<random> npx playwright test` | typecheck clean; 149 passed, 1 skipped (13 files); build ok; e2e 11 passed, 2 skipped (the real-Element specs, gated by `LC_ELEMENT=1`) |
| Hosting image | `deploy/build-context` staged as `deploy.sh` does, `podman build`, `podman run -p 127.0.0.1:<random>:8080`, then container and image removed | `/` 200, `/healthz` 200, `/index.html` 200 (`Cache-Control: no-cache`), unknown path 200 (SPA fallback), `/assets/nope.js` 404, a hashed JS asset 200 with `Content-Encoding: br` and `immutable`. Headless Chrome on the container: home and a practice table render (Pixi canvas), no CSP violations or page errors |
| Helm chart | `helm lint` / `helm template` (local only, no cluster) | lint ok; renders BuildConfig, ImageStream, Deployment, Service, Route for host `lock-and-croak.widgets.datanauten.de`, image `…/marcade/lock-and-croak:latest` |

The `apk-*.png` screenshots are in `e2e/results/`, which is git-ignored, so they stay local.

## Hosting setup (`deploy/`)

Ported from Bunkerfunk's `deploy/` (same house pattern as the marcade widgets): `Dockerfile` (alpine stage
precompresses `dist/` with gzip + brotli, `nginx-unprivileged` serves it on :8080), `nginx/default.conf.template`
(CSP, cache rules, SPA fallback with real 404s under `/assets/`, `/healthz`), Helm chart
`helm/lock-and-croak/` (BuildConfig + ImageStream + Deployment with ImageChange trigger + Service + cert-manager
edge-TLS Route), `deploy.sh` (npm ci, `npm run build -w @lockcroak/widget`, helm, `oc start-build --from-dir`,
rollout, verify; keeps the previous release's hashed assets for 14 days), `README.md`, `.gitignore`
(`build-context/`). Names: release/image/route `lock-and-croak`, namespace `marcade`, host
`lock-and-croak.widgets.datanauten.de`, env prefix `CROAK_` (`CROAK_CONNECT_SRC`, `CROAK_FRAME_ANCESTORS`,
`NGINX_ENVSUBST_FILTER=^CROAK_`).

CSP is strict: `script-src 'self'` **without** `'wasm-unsafe-eval'` (the game ships no WebAssembly; Pixi is
loaded with `pixi.js/unsafe-eval`), `connect-src 'self'`, `default-src 'none'`, no `X-Frame-Options`
(framing via `frame-ancestors … *` for Element Desktop's `vector://vector`). The CSP meta in the built
`index.html` (`apps/widget/vite.config.ts`) still lists `'wasm-unsafe-eval'` and `connect-src data: blob:`;
browsers enforce both policies, so the header wins. Nothing was deployed: `deploy.sh` needs a human `oc login`.

## Multiplayer test fixes (2026-12-29)

A two-homeserver test (Element Web on blackpony.club, next.marcade.app on marcade.app, 3-4 players,
plain and encrypted rooms) passed every scenario; these game-side findings are fixed, each with a
regression test in `apps/widget/test/multiplayer-fixes.test.ts`:

- **Bare widget URL (no query template):** inside a frame the game no longer silently drops to the
  offline room. It talks the widget API anyway (matrix-widget-api adopts the host's widget id) and
  learns user and room id from its own `hello`; if the host is silent for 5 s it plays offline with a
  visible warning on the home screen. The Player's `matrix_user_id` / `matrix_display_name` names are read too.
- **Stale timeout claims:** before posting a claim a client re-reads the latest chain events from
  the host; if the frog already acted (the host had dropped that last live event) there is no claim.
  If the host refuses the read, it sends a hello and claims only on the next round. Claim rules and
  validation in `packages/sim` are unchanged.
- **Host-order-independent state:** newest event per (type, state_key) by `origin_server_ts`, in the
  room read and in the store (power levels arriving newest first no longer leave the oldest).
- **Room version 12:** creators (sender of `m.room.create` + `additional_creators`) have top power;
  new read-only capability `receive.state_event:m.room.create#`. "Let everyone save" shows for whoever
  may change power levels while members cannot save frogs as state.
- Not game-side / not changed: the store catalog's `add_widget_url` (fixed separately), the Player's
  rust-sdk WASM loading message. The new capability means hosts ask for consent once more.

## Open issues

Both major findings from the QA pass are **fixed** in the pinned commit:

1. **major, fixed in `0ccd282`**: "From the home screen a frog cannot tell that it is seated and that a hand,
   even its own turn, is running." (QA: B tapped ‹ while seated, A started a hand, B's home still said "Join
   the pond", `e2e/results/qa/room2-08-B-home-hand-running.png`; risk of 45+15 s timeout, auto-fold and
   sitting out, GAME.md §3.3.) Now a seated frog sees a "Back to the table" / "Your turn!" button, a sound,
   and a toast above an open sheet, and home redraws when the sheet closes. Covered by the e2e test above.
2. **major, fixed in `09c1c87`**: "Result sentences paste the title-case hand name into the middle of a
   sentence; in German the grammar is wrong." (QA: "Du gewinnst 40 mit Ein Paar Vieren!", "You had Pair of
   kings.") Hand names are now lowercase with an article in English and in the right case after "mit" and
   "hattest" in German. Covered by `apps/widget/test/words.test.ts` and seen on the emulator (lines above).

Re-checked on 2026-12-28 for the follow-up task (no code change needed, both already in `09c1c87` / `0ccd282`):
home shows "Back to the table" with "A hand is running and you are in it" / "A hand is running · you play the
next one" / "You sit at the table", and a sun-coloured "Your turn!" button (DE "Zurück zum Tisch",
"Du bist dran!"); result lines read "with a pair of fours", "only the highest card, an ace", DE "mit einem
Paar Vieren", "mit zwei Paaren, Damen und Dreien", "Du hattest nur die höchste Karte, einen König" (the
apposition takes the accusative of "Karte"; "ein König" appears in the nominative only, so the line keeps
"einen König" on purpose).

Still open:

- **minor**: in the practice pond list, the three empty stars of the unlocked Pond 1 are drawn dark navy and
  can read as "3 stars earned" next to the grey stars of locked ponds (`apk-07-browser-ponds.png`).
- **minor**: the dist also ships `.woff` fallbacks. `BundledWidget.mimeOf` knows `woff2` but not `woff`, so
  those would be served as `application/octet-stream`. Every WebView in the target range loads the `woff2`
  first, so this has no visible effect.
- **minor**: the CSP meta in `apps/widget/vite.config.ts` still allows `'wasm-unsafe-eval'` and
  `connect-src data: blob:`, which the game does not use. Harmless under the stricter nginx header, but
  inside the APK (no nginx) only the meta applies; tightening it changes the bundle, so `bundle.rev` would have
  to move too.
- The six other games in `app.json` have no `-Pmarcade.widgetDist.<id>` in this local build and log "no widget
  bundle"; that is expected for a three-game test build, not a defect.

## What was not tested

- A real round **inside the APK** (the widget host, `io.marcade.medal` / `io.marcade.progress` reaching the
  app, the medal card, logcat "blocked" lines for the game), because of the server 503 above. Logcat showed no
  `MatrixWidget: blocked` lines, but the widget never loaded in the APK.
- A group with a second account, the challenge chat card, notifications from the manifest rule.
- The single-game APK (`-Pmarcade.game=lock_and_croak`) and `lintVitalFdroidRelease` for it.
- `tools/build-widget-bundle.sh lock_and_croak` (needs `bundle.git` to exist).
- Real Element Web / Desktop in plain and E2EE rooms (GAME.md checklist) in this pass.

## Steps that need the owner

1. Create the GitHub repo `yncyrydybyl/lock_and_croak` (public or private; there is no LICENSE file yet, so pick one before a public
   push; if private, add a read-only deploy key and the secret `GAME_DEPLOY_KEY_LOCK_AND_CROAK` in
   `marcade-cabinet-android`) and push commit `0ccd282f28bd24d427e079e0fcf69bc478439223` (or a later one,
   then update `bundle.rev` in **both** `game.json` copies). Then `bundle.git` stops being a TODO value.
2. Review and commit the uncommitted cabinet changes in both repos (listed above), push the Android branch
   (`cabinet` remote only, never `fork`), run CI, and tag when ready.
3. Look at the auth service behind `matrix.marcade.app`: authenticated calls answer 503 "Unable to introspect
   the access token" (seen 2026-12-28 02:21-02:23). After that, play one round inside the APK.
4. Redeploy the provisioner with `games/lock_and_croak` (join pages, game space `#lock_and_croak:marcade.app`,
   single-game accounts). The Marcade app itself does not need it.
5. Hosting for `https://lock-and-croak.widgets.datanauten.de/`: the setup is ready in `deploy/` (see above, and
   `deploy/README.md`); a human runs `oc login --web https://api.astra.dtn10.de:6443` and `deploy/deploy.sh`.
   DNS is covered by the existing `*.widgets.datanauten.de` wildcard. A store catalog entry is a separate step
   (never `build:store` from an agent).
