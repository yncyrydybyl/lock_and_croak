# Lock & Croak widget: URL and capabilities

Widget URL (add as a custom widget, e.g. `/addwidget <url>` in Element):

```
https://<host>/?widgetId=$matrix_widget_id&userId=$matrix_user_id&roomId=$matrix_room_id&displayName=$matrix_display_name&theme=$org.matrix.msc2873.client_theme&clientLanguage=$org.matrix.msc2873.client_language&clientId=$org.matrix.msc2873.client_id
```

The list lives in one place, `src/net/capabilities.ts`, and is requested synchronously at module
load (`net/room.ts` from `main.ts`), because Element sends its single capabilities request on
iframe load. `test/room.test.ts` checks that every requested capability is listed here.

| Capability | Why |
|---|---|
| `io.element.requires_client` | the table needs a Matrix client |
| `org.matrix.msc2762.send.state_event:io.lock_and_croak.frog` | my own frog profile (look, level, counters, medals) as state, `state_key` = my user id |
| `org.matrix.msc2762.receive.state_event:io.lock_and_croak.frog` | everybody's frog profile (pond board, names, colours) |
| `org.matrix.msc2762.receive.state_event:m.room.member` | display names, and new members (they get a digest) |
| `org.matrix.msc2762.receive.state_event:m.room.power_levels#` | read only (state key `""`): may I save my frog as state, or does it go to the timeline (no 403 every session) |
| `org.matrix.msc2762.receive.state_event:m.room.create#` | read only (state key `""`): in room version 12 and later the room's creators (sender of `m.room.create` plus `additional_creators`) hold the top power and are not listed in `power_levels.users`; without this the creator would count as `users_default` |
| `org.matrix.msc2762.send.event:io.lock_and_croak.frog` / `org.matrix.msc2762.receive.event:io.lock_and_croak.frog` | timeline fallback for the frog profile where members may not send state |
| `org.matrix.msc2762.send.event:io.lock_and_croak.seat` / `org.matrix.msc2762.receive.event:io.lock_and_croak.seat` | sit on a lily pad, leave, sit out, I'm back, daily refill |
| `org.matrix.msc2762.send.event:io.lock_and_croak.hand` / `org.matrix.msc2762.receive.event:io.lock_and_croak.hand` | "Next hand": the hand start with button, deal order and stacks |
| `org.matrix.msc2762.send.event:io.lock_and_croak.key` / `org.matrix.msc2762.receive.event:io.lock_and_croak.key` | each frog's padlock for the hand (public key + proof); doubles as the heartbeat |
| `org.matrix.msc2762.send.event:io.lock_and_croak.shuffle` / `org.matrix.msc2762.receive.event:io.lock_and_croak.shuffle` | each frog locks and shakes the jar (re-encrypted, permuted deck + seed commitment) |
| `org.matrix.msc2762.send.event:io.lock_and_croak.share` / `org.matrix.msc2762.receive.event:io.lock_and_croak.share` | key turns: decryption shares for hole cards, flop, turn, river and showdown |
| `org.matrix.msc2762.send.event:io.lock_and_croak.act` / `org.matrix.msc2762.receive.event:io.lock_and_croak.act` | betting: fold, check, call, bet, raise, all-in |
| `org.matrix.msc2762.send.event:io.lock_and_croak.reveal` / `org.matrix.msc2762.receive.event:io.lock_and_croak.reveal` | "the pond tells all": per-hand key and shuffle seed for the audit |
| `org.matrix.msc2762.send.event:io.lock_and_croak.claim` / `org.matrix.msc2762.receive.event:io.lock_and_croak.claim` | timeouts: a frog that did not answer in time is checked/folded, or the hand is cancelled or voided |
| `org.matrix.msc2762.send.event:io.lock_and_croak.hello` / `org.matrix.msc2762.receive.event:io.lock_and_croak.hello` | "I just opened the game and miss data" |
| `org.matrix.msc2762.send.event:io.lock_and_croak.digest` / `org.matrix.msc2762.receive.event:io.lock_and_croak.digest` | the answer: table snapshot + the last hands' events + frogs + Bluff Gallery, so late joiners, reloads and E2EE newcomers catch up |
| `org.matrix.msc2762.send.state_event:io.element.widgets.layout#` / `org.matrix.msc2762.receive.state_event:io.element.widgets.layout#` | optional, only requested in Element (`clientId` = `io.element.web` or missing): maximise the widget when the iframe may not use the Fullscreen API (see below) |
| `org.matrix.msc2762.send.state_event:m.room.power_levels#` | **not requested at start.** Only when a user who may change power levels presses "Let everyone save their frog" (sets `events["io.lock_and_croak.frog"] = 0`), via MSC2974 renegotiation. |

Never requested: `m.room.message`, `m.room.encrypted` or any other chat content.

Marcade host actions (not capabilities; other hosts refuse them and the game ignores that):
`io.marcade.medal {id, name, icon}` and `io.marcade.progress {stars, level}` (`src/net/marcade.ts`).

Cabinet notification rule: `{ "type": "io.lock_and_croak.hand", "when": "sender != me", "text": "{sender} opened a new hand 🐸" }`;
`send.state_event` lists `io.lock_and_croak.frog`.

State is read host-order-independently: of several events per (type, state_key) the one with the
newest `origin_server_ts` wins (next.marcade.app answers state reads with history, newest first).

A bare URL without the query template, inside a frame: the game still talks the widget API
(matrix-widget-api adopts the widget id from the host's first request) and learns the user and room
id by reading back its own `hello`. If the host sends nothing within 5 s, or the ids cannot be
learnt, it plays offline and shows "Not connected to the room: the widget link is missing its
settings" on the home screen. The Marcade Player's own template names (`matrix_user_id`,
`matrix_display_name`, `matrix_room_id`, `matrix_widget_id`) are understood too.

Outside a frame, or with `?mode=local`, the game runs offline (BroadcastChannel `lockcroak` +
localStorage log `lockcroak.local.log`, last 1500 events). Open two or three tabs with
`?mode=local&name=A`, `&name=B`, `&name=C` to play together. Dev builds only: `&clock=+90s` shifts
"now" to test timeouts, `&dev=evil-shuffle` (also `evil-sk`, `evil-seed`, `evil-share`, `evil-key`)
makes this tab cheat so the audit can be seen catching it.
Language: `?lang=en|de` -> saved choice -> `clientLanguage` -> browser -> English.

## Network

The widget talks to nothing but the Matrix client (postMessage). No CDN, fonts bundled
(`@fontsource/fredoka`, `@fontsource/nunito`), art and sound generated in code, no analytics.
Production CSP (meta, `vite.config.ts`): `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; ...`.

## Full screen / maximise

The full screen button (home and table, key `F`) picks the first way that works:

1. **Fullscreen API** (`document.documentElement.requestFullscreen()`), when `document.fullscreenEnabled`
   (Element Web/Desktop create the widget iframe with `allowFullscreen`).
2. **Element room layout**: put this widget into the `center` container of `io.element.widgets.layout`
   (only in Element, only after the user approved the layout capability; it changes the layout for
   everyone in the room and needs the power level for state events, so the game asks first).
3. **Tip** for the client: Element - pin the widget, then use the widget header's maximise button;
   Marcade Player and Element X already show the widget full window.
