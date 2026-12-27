# Lock & Croak (DE: "Schloss & Quak")

Texas Hold'em with play money for a Matrix room, on a moonlit pond where **nobody deals and nobody can peek**. Every player is a little frog with a coloured padlock. The deck is sealed in a glass jar, each frog locks it and shakes it, a card turns face up only when every frog turns their key, and after every hand **the pond tells all**: every shake and every key turn is checked, and each frog's lock glows green or red.

- id: `lock_and_croak`, event namespace `io.lock_and_croak.*`, npm scope `@lockcroak`
- Players: families, friend groups, kids 10+ and adults with no tech knowledge. EN and DE ("du"). Phones first, portrait.
- Chips are shiny pebbles called **glints** (DE: "Glitzer"). They have no value, cannot be bought, cannot be cashed out and refill once a day. The UI never uses the words "casino", "bet money" or "real money".
- Built per `/home/t/projects/marcade/marcade-cabinet/docs/game-playbook.md`: Sorting Socks shape, art and sound in code, Matrix widget API only.

---

## 1. Judging

Two concepts were scored 1-10. Both use Texas Hold'em, a public-domain card game, plus the published Barnett-Smart mental-poker protocol. Neither recreates a poker app, TV show or existing product. The new idea in both is that the anti-cheat cryptography becomes a visible, cute ritual and a social moment after every hand. So neither is "a known game renamed" in the sense the owner rejects. Both lose points on originality because the card game itself is standard.

| | Lock & Croak | Padlock Party |
|---|---|---|
| Fun for families and friend groups | 8: frogs, jar dance, "pond tells all" | 8: Locklings, Bluff Gallery is a great social hook |
| Originality | 7 | 7 |
| Multiplayer without a server | 9: one event chain, `prev` hashes, first valid event per slot, clear void/forfeit rules, digest for late joiners | 7: uses room state for seats (needs PL changes), sleeper rule voids the hand but keeps a fold, which is ambiguous |
| Platform fit (playbook) | 8: timeline events at PL 0, hello + digest, `?mode=local`, practice bots give levels and stars | 7: state-heavy, no clear level/star track for challenge cards |
| Buildability in one session | 6: big but well scoped (exhaustive evaluator, side pots, replay test) | 5: same work, plus original suits and face cards that cost art time and confuse beginners |
| **Total** | **38** | **34** |

**Winner: Lock & Croak.** Grafted from Padlock Party:

1. **The Bluff Gallery** and the **morning-after replay**: since the audit reveals every hole card anyway, it is turned into the social payoff. Bluffs that worked get a card in the gallery and a medal.
2. **One seed per shuffle, committed with a hash**: all re-encryption randomness and the permutation come from `HKDF(seed)`, so the audit is just "reveal the seed and recompute". Simpler than committing to permutation and randomness separately.
3. **Hand id chained to the previous hand** (the start event names the hash of the previous verdict), so the table history is one chain.
4. **Seat cap of 6** in v0.1 (Synapse rate limits, shuffle chain under 25 s). 8 seats are a later flag.
5. **Timed-out bettor checks if checking is free, otherwise folds** (kinder than always folding).
6. **A flat 2-big-blind penalty** on top of the forfeit for whoever stalls or cheats, so leaving at the right moment never pays.
7. **The illustrated explainer** ("Why nobody can peek", 4 cute panels, no crypto words), plus **"Sit out"** and an automatic key-phase check that acts as a heartbeat.

Not taken: Padlock Party's original suits and face cards. Standard suits (drawn in code) are easier for beginners and kids; a 4-colour deck option covers readability.

---

## 2. Pitch

Sit on a lily pad, get 1000 glints and play Hold'em with your friends right in the chat. There is no dealer and no server, and nobody, not even a frog with a modified app, can see your cards or stack the deck without being caught. You watch it happen: each friend snaps a padlock on the jar and gives it a shake, and cards flip only when everyone turns their key. When the hand is over, the pond tells all. Every lock lights green, the bluffs come out and the best ones go into the Bluff Gallery.

No reflexes are needed, so 3.5-4 s of E2EE latency only makes the jar dance a bit longer. Alone, you practise against frog bots on 8 practice ponds that run exactly the same protocol.

---

## 3. Rules

### 3.1 Poker rules (no-limit Texas Hold'em)

- Standard 52-card deck, standard hand ranking (high card to royal flush, ace high or low in straights, no suit ranking).
- Seats: 2-6 frogs per room table (one table per room). Starting stack 1000 glints. Blinds fixed at 10/20 (no antes, no rising blinds in v0.1).
- Button moves one seat clockwise to the next seated, not sitting-out frog each hand. Small blind left of the button, big blind left of that. **Heads-up:** the button posts the small blind and acts first preflop, last after the flop.
- Each frog gets 2 hole cards. Streets: preflop, flop (3), turn (1), river (1). No burn cards (they protect nothing here).
- Actions: fold, check, call, bet, raise, all-in. Minimum bet = big blind. Minimum raise = the size of the last full bet or raise on this street. An all-in that is smaller than a full raise does not reopen betting for frogs who already acted.
- Side pots: built from all-in amounts in ascending order; each pot is won by the best hand among the frogs eligible for it. Split pots share equally; odd glints go one at a time to the winners in seat order starting left of the button.
- Showdown order: the last aggressor on the river shows first, otherwise the first frog left of the button. In this game every remaining hand is opened at showdown automatically (all cards become public at the audit anyway, so mucking saves nothing).
- A frog with 0 glints sits out until the daily refill.

### 3.2 Glints and the daily refill

- Glints are table stacks derived from the chain (§6). They are never self-reported.
- **Daily refill:** once per UTC day (by the `origin_server_ts` of the seat event), a frog with fewer than 1000 glints may refill to 1000 between hands (`seat` with `act:"refill"`). The fold enforces once per day per frog per room.
- Leaving and sitting down again restores your last stack (no dodging). There are no purchases, transfers or gifts of glints.

### 3.3 Fair-play ladder (consequences)

| Situation | Effect |
|---|---|
| A frog misses the **key phase** (no `key` in time) | Hand cancelled before any card exists, no blinds taken, no penalty. The frog is set to sitting out. This doubles as the heartbeat. |
| A frog misses a **betting turn** | Checks if that is free, otherwise folds. After 2 timed-out turns in a row the frog is set to sitting out after the hand. |
| A frog misses a **protocol step** after keys (shuffle, a share, the reveal) | Hand **voided**. The missing frog loses the glints it already put in the pot plus 2 big blinds (capped by its stack), split evenly among the other frogs in the hand (odd glints by seat order). Everyone else gets their own contributions back. The missing frog sits out until it taps "I'm back". |
| The audit finds a **bad proof, a wrong shuffle or a wrong key** | Hand voided, same forfeit as above for the frog that failed the first check. Its lock glows red with a reason ("shook the jar wrong", "turned a fake key"), and it cannot join the next 3 hands. |

Leaving at the right moment never pays: a frog that stalls always loses at least what it put in, plus 2 big blinds.

### 3.4 Practice ponds (solo)

8 practice ponds with 1-5 frog bots of rising skill. Bots run the full protocol on keys that live on your device, so these hands are labelled **"practice"** and never count for room boards. Practice hands use the same engine, timers off (bots answer at once, the jar dance still plays at a short length).

---

## 4. Core loop

1. **Sit down.** Tap a free lily pad (2-6 seats). You get 1000 glints on your first sit. Once at least 2 frogs sit and are not sitting out, anyone can tap **"Next hand"**.
2. **Keys.** Each client makes a fresh per-hand key and posts its public key with a Schnorr proof. On screen your padlock appears on your pad. The joint key is the sum of all keys.
3. **Seal the jar.** In seat order starting left of the button, each frog's client re-encrypts and permutes all 52 cards with randomness from its secret seed and posts the new deck plus a hash commitment to the seed. You see "Pip is shaking the jar...", a new lock goes on and the jar wobbles. Fully automatic.
4. **Deal.** For your hole cards every other frog posts a decryption share with a proof; only your own client adds your share, so the cards flip only on your screen. Flop, turn and river need shares from everyone, posted automatically, one batched event per frog per street.
5. **Bet.** Big thumb buttons (Fold, Check/Call, Bet/Raise) and a pebble slider with quick picks (½ pot, pot, all-in). 45 s per action plus 15 s grace, shown as a dragonfly circling your pad. Side pots show as separate puddles.
6. **Showdown.** Remaining frogs' cards open (shares from everyone). The evaluator names hands in plain words ("Two pairs, kings and fives" / "Zwei Paare, Könige und Fünfen") and the pebbles hop to the winner.
7. **The pond tells all.** Every frog publishes its per-hand secret key and its shuffle seed. Each client runs `verifyHand()`. Every padlock lights green (or red with a reason). The replay shows every hole card; bluffs that won go to the **Bluff Gallery**.
8. **Between hands:** daily refill, the room's **pond board** (biggest pot, best hand, honest-frog streak, Bluff Gallery), medals and the explainer.

Hands take 1-4 minutes. The table can sit idle for days; whoever drops by taps "Next hand" when at least one other frog is around. A cabinet notification tells seated frogs that a hand started.

---

## 5. Levels and progression

Nothing changes the odds. Progression is cosmetic plus practice stars.

- **Frog level** (per room, own state): XP = 10 per hand played to the end + 5 per pot won + 20 per verified "honest" hand streak milestone (every 10). Level n needs `50·n·(n+1)/2` XP, level 1 needs 0 (L2 at 150, L5 at 750, L10 at 2750; an earlier draft said "L2 at 50", which does not fit the formula). Pinned by a unit test.
- **Unlocks** by level: L1 6 frog colours (each with a bold pattern for colour-blind players), L2 hats start (lily bud, acorn cap, tiny crown of reeds, beanie, flower, headphones, one every level up to L7), L8 lantern styles for your pad, L10 golden padlock, L12 firefly trail, then a pad decoration every 2 levels.
- **Practice ponds** 1-8 (`level` for `io.marcade.progress`): Pond 1 = 1 easy bot ... Pond 8 = 5 sharp bots. A pond session is 15 hands or until one side is bust. Stars 0..3: 1 star for finishing with more than you started, 2 for doubling, 3 for busting every bot. The best stars per pond are kept; a pond unlocks with 1 star on the previous one. `io.marcade.progress {stars: best stars of the current pond (0..3), level: highest unlocked pond}`.

---

## 6. Room play (no server)

### 6.1 Model

- **The table is one event chain** of timeline events (PL 0). Every event names its `hand` (the event id of the hand start) and `prev` (the event id it follows). Every client folds the same chain into the same state (pure `packages/sim` + `packages/cards`).
- **First valid event per slot wins**, ordered by `(origin_server_ts, event_id)`. A slot is "the next expected event" (e.g. "shuffle by seat 3", "Bo's action at seq 7"). Anything malformed, oversized, out of turn, from the wrong sender or with a bad proof is ignored identically by every client. Shares for one street from one frog are one slot.
- **Each frog writes only its own events.** The verdict, the stacks and the board are derived by every client and never trusted from anyone.
- **Stacks travel in the hand start.** `hand` carries the stacks every seated frog starts with. Clients that folded the previous hand reject a `hand` whose stacks differ from their own fold; the next valid one counts. Every other seated frog's `key` names that `hand`, which is the endorsement a newcomer relies on (it accepts a hand start only once all its keys arrived).
- **Hand chaining:** `hand.prevHand` = SHA-256 of the canonical previous verdict (hand id, stacks after, void flag). The very first hand of a room uses `"genesis"`.
- **Timeouts:** each wait starts at the `origin_server_ts` of the event that opened it. Betting: 45 s + 15 s grace. Automatic protocol steps (key, shuffle, share, reveal): 30 s + 15 s. After the deadline any seated frog may post `claim`. A claim counts only if its own `origin_server_ts` is past the deadline and the awaited event did not arrive before the claim in chain order. Clients post claims automatically with a random 0-5 s jitter; only the first valid one counts.
- **Partial history:** Element serves about 20 events to `read_events`, and new E2EE members cannot read older events. So: a per-room localStorage cache (`lockcroak.room.<user>|<room>`) plus the Sorting Socks **hello + digest** pattern (ranked responder delay `500 + rank·2500 + jitter`, rank ≤ 4, cancelled by another digest, at most one per 10 s; hello at most once per 20 s; digest sent after a join). A newcomer may watch a running hand from the digest; it sits in from the next hand.
- **Practice tables** are local only (`LocalRoom` with bots), never sent to the room.
- **Local multi-tab test:** `?mode=local&name=A`, `&name=B`, `&name=C` (BroadcastChannel `lockcroak` plus a shared localStorage log `lockcroak.local.log`, last 1500 events). Dev-only `&clock=+90s` shifts "now" to test timeouts.

### 6.2 Cryptography (`packages/cards`)

All on ristretto255 via `@noble/curves` (no cofactor pitfalls). Points and scalars travel as base64url (43 chars). Every decoded point is checked as a valid ristretto encoding and not the identity (where the identity is not allowed); scalars must be canonical and below the group order.

- **Card points:** `M_i = hashToRistretto("lock_and_croak/v1/card", i)`, i = 0..51, fixed and public.
- **Per-hand key:** `sk` random scalar from the widget (`crypto.getRandomValues`, never in the sim), `pk = sk·G`. Schnorr proof of knowledge with Fiat-Shamir challenge `H("lock_and_croak/v1/key", room, hand, mxid, pk, R)`. Joint key `PK = Σ pk_j`.
- **Deck:** the initial deck is the open encryption `(O, M_i)` (identity, card). Shuffle by frog j: from 32-byte `seed_j`, `HKDF-SHA-256(seed_j, info="lock_and_croak/v1/shuffle|hand|mxid")` gives the Fisher-Yates permutation and 52 re-encryption scalars `s_i`. New deck: `out[k] = (C1 + s·G, C2 + s·PK)` of `in[π(k)]`. Commitment `c_j = SHA-256("lock_and_croak/v1/commit" ‖ hand ‖ mxid ‖ seed_j)`.
- **Decryption share** for card position k with ciphertext `(C1, C2)`: `d = sk·C1` plus a Chaum-Pedersen proof that `log_G pk = log_C1 d`, challenge `H("lock_and_croak/v1/share", room, hand, mxid, k, pk, C1, d, A, B)`. Card point `= C2 − Σ d_j`, mapped back to its index via the fixed table; anything else is a protocol fault.
- **Positions:** hole cards are deck positions `2·s` and `2·s+1` for the s-th seat in deal order (left of the button), flop `2n..2n+2`, turn `2n+3`, river `2n+4`.
- **Private hole cards:** other frogs post shares for your positions; your client computes your own share locally and never posts it before the showdown. At showdown frogs post their own shares for their hole cards.
- **Audit (`verifyHand(transcript)`, pure, no DOM):** checks every Schnorr and Chaum-Pedersen proof, that each revealed `sk` matches its `pk`, that each revealed seed matches its commitment and recomputes exactly the posted shuffle, that every share equals `sk·C1`, that all decrypted points are distinct valid cards, and that the poker fold is consistent. It returns `{ok, faults: [{mxid, step, reason}]}`; the first fault in chain order names the frog that failed.
- **API shape** follows Barnett-Smart / geometryxyz/mental-poker (`setup`, `keygen`, `proveKey`, `aggregateKeys`, `mask`, `remask`, `shuffle`, `computeShare`, `verifyShare`, `unmask`) so a real zero-knowledge shuffle proof (Bayer-Groth) can replace the commit-and-reveal audit later. Randomness always comes in from outside.

What this guarantees and what it does not goes into `SECURITY.md` (§10).

### 6.3 Event types (exact)

All content carries `v: 1`. Every `parse*` validates types, ranges and lengths and drops anything unknown or oversized (cap 8 KB per event). Unknown `v` is ignored. `hand` and `prev` are Matrix event ids (≤ 255 chars).

| type | kind | content |
|---|---|---|
| `io.lock_and_croak.frog` | state, `state_key` = own mxid (timeline fallback) | `{v:1, name?, look:{color 0..5, hat 0..15, lantern 0..7}, xp, level, hands, honestStreak, bestHonest, pots, biggestPot, best:{rank, cards[5]}?, medals[], ts}` |
| `io.lock_and_croak.seat` | timeline | `{v:1, act:"sit"\|"leave"\|"out"\|"back"\|"refill", pad?: 0..5}` (`pad` only with `sit`) |
| `io.lock_and_croak.hand` | timeline | `{v:1, prev, prevHand, button: mxid, seats:[{mxid, stack}] (2..6, deal order), blinds:[10,20]}` (the event id is the hand id) |
| `io.lock_and_croak.key` | timeline | `{v:1, hand, prev, pk, proof:{R, z}}` |
| `io.lock_and_croak.shuffle` | timeline | `{v:1, hand, prev, deck:[[C1, C2]] (exactly 52), commit}` (about 4.6 KB) |
| `io.lock_and_croak.share` | timeline | `{v:1, hand, prev, street:"hole"\|"flop"\|"turn"\|"river"\|"show", shares:[{k, d, c, z}] (1..10)}` |
| `io.lock_and_croak.act` | timeline | `{v:1, hand, prev, seq, a:"fold"\|"check"\|"call"\|"bet"\|"raise"\|"allin", to?}` (`to` = total committed this street after the action, integer) |
| `io.lock_and_croak.reveal` | timeline | `{v:1, hand, prev, sk, seed}` |
| `io.lock_and_croak.claim` | timeline | `{v:1, hand, prev, who: mxid, step:"key"\|"shuffle"\|"share"\|"act"\|"reveal"}` |
| `io.lock_and_croak.hello` | timeline | `{v:1}` |
| `io.lock_and_croak.digest` | timeline | `{v:1, re?, table:{seats, sittingOut, refills, banned}, lastVerdict, hands:[transcript] (≤ 2), frogs{mxid: Frog} (≤ 60), gallery:[bluff] (≤ 20)}` |

Field rules:

- **seat**: `sit` takes a free pad; first valid wins. `leave`/`out` take effect after the running hand. `refill` is valid between hands once per UTC day per frog (by `origin_server_ts`) when the stack is below 1000.
- **hand**: valid only between hands, from a seated frog, when ≥ 2 frogs are seated and not sitting out or banned, with `button`, the `seats` order and each seat's `stack` exactly as the fold predicts.
- **key** slot per seated frog (any order). **shuffle** slots in deal order, each naming the previous shuffle (or the last key) as `prev`. **share** slots per frog per street. **act** slots by `seq` and the expected actor. **reveal** slot per frog after the last street or the last fold.
- **frog**: `ts` picks the newer copy; counters are the frog's own claims for medals and the board, not for glints. `medals` ≤ 16 ids.
- **digest**: transcripts are full (keys, shuffles, shares, acts, reveals) so a newcomer can re-verify the last hand itself. Merge is add-only: events by id, frog only when its `ts` is newer, your own frog only when you have none. Pending local events never go into digests.

Approximate volume: a 6-frog hand is about 6 keys + 6 shuffles + 24 shares + ~15 acts + 6 reveals ≈ 57 events. Sending backs off on HTTP 429 (Antastic pattern) and shares are batched per street.

### 6.4 Capabilities (final list, goes to `apps/widget/CAPABILITIES.md`)

```
io.element.requires_client
org.matrix.msc2762.send.state_event:io.lock_and_croak.frog
org.matrix.msc2762.receive.state_event:io.lock_and_croak.frog
org.matrix.msc2762.receive.state_event:m.room.member
org.matrix.msc2762.receive.state_event:m.room.power_levels#
org.matrix.msc2762.send.event:io.lock_and_croak.<t>     for t in frog, seat, hand, key, shuffle, share, act, reveal, claim, hello, digest
org.matrix.msc2762.receive.event:io.lock_and_croak.<t>  for the same list
```

Plus the layout state `io.element.widgets.layout` (key `""`) only when `clientId` is `io.element.web` or empty. The power-levels send capability is requested later via MSC2974 only for the admin "Let everyone save" button. Requested synchronously at module load. Never `m.room.message` or `m.room.encrypted`.

Cabinet notification rule: `{ "type": "io.lock_and_croak.hand", "when": "sender != me", "text": "{sender} opened a new hand 🐸" }`. `send.state_event` lists `io.lock_and_croak.frog`.

---

## 7. Medals

Reported via `io.marcade.medal {id, name, icon}` with the localised name, at most once per session, `.catch(() => undefined)`. Practice hands count only where noted.

| id | EN | DE | Earned when | Icon |
|---|---|---|---|---|
| `first_croak` | First Croak | Erstes Quaken | You play your first full hand at a room table (practice counts). | 🐸 |
| `first_lock` | Snap! | Klick! | Your padlock goes on a room jar for the first time. | 🔒 |
| `honest_lock` | Honest Lock | Ehrliches Schloss | 25 room hands in a row in which you took part pass the audit. | ✅ |
| `pond_shark` | Pond Shark | Teichhai | You win a single pot of at least 1000 glints. | 🦈 |
| `bluff_frog` | Bluff Frog | Bluff-Frosch | You win a pot without showdown after betting the river, and the audit shows a folded frog had the better hand (enters the Bluff Gallery). | 🎭 |
| `lily_royale` | Lily Pad Royale | Seerosen-Royale | You win a pot with a straight flush or better. | 👑 |
| `side_puddle` | Side Puddle | Nebenpfütze | You win a side pot while another frog takes the main pot. | 💧 |
| `last_frog` | Last Frog Standing | Letzter Frosch am Teich | You hold every glint at a room table that started with 4 or more frogs. | 🏆 |
| `night_shift` | Night Shift | Nachtschicht | 100 hands in one room. | 🌙 |
| `pond_master` | Pond Master | Teichmeister | 3 stars on practice pond 8 (practice counts, it is the point). | 🎓 |

---

## 8. Look

- **Scene, portrait first (380x700 design size):** a round lily-pad table on a moonlit pond at dusk. Up to 6 pads around it, each with a frog, its padlock and its pebble stack. The glass jar sits in the middle; the board cards lie on a big central leaf; pots are puddles of pebbles. Your own pad is at the bottom, large, with your two cards fanned and big thumb buttons plus the pebble slider below. Landscape (≥ 5/4) puts the table left and the action panel right. Tap targets ≥ 48 px, safe-area insets, works in Element's short pinned drawer (compact mode hides the board and the pond board).
- **Style:** the Sorting Socks recipe with our own palette, everything drawn in code (PixiJS v8 + canvas, 100-unit design space, one ink weight for outlines, one for details). Night water `#1f3b4d`, moon `#fff3c4`, lily green `#7cc576`, pad dark `#4e9a52`, ink `#1d2230`, card paper `#fffaf0`, firefly `#ffe46b`, verdict green `#58d68d`, verdict red `#ff6b6b`. Hearts/diamonds `#e0475b`, spades/clubs `#1d2230`; the 4-colour option turns diamonds blue `#3d7be0` and clubs green `#2f9e5b`.
- **Frogs:** Pip, Bo, Moss, Lulu, Fennel and Dot are the default names for bots and the colour names. Round bodies, big eyes, separate face layers (blink, smug, nervous, happy, sleepy), a throat sac that puffs on a croak. Each colour carries one bold mark (spots, stripes, star, heart, ring, zigzag).
- **The crypto as a toy:** padlocks in the frog's colour snap onto the jar with a click; the jar wobbles during each shake; keys turn with a little glint when a share arrives (a tick appears once its proof checks); at the audit every lock pops off and lights green, or turns red and rattles, with a speech bubble naming the reason.
- **Life:** damped springs (squash K≈380, tilt K≈260, damping ≈ 0.3), pebbles hop in arcs to the winner, ripples on every bet, fireflies drift, frogs blink and glance at whoever acts. The dragonfly circles the acting pad and turns orange in the grace period. Confetti and a lily bloom on a big win. Reduced motion stops idle life and cuts tweens to ≤ 60 ms; the game stays fully playable.
- **Explainer:** "Why nobody can peek" in 4 panels (lock, shake, turn keys, the pond tells all), first visit and from the menu. No crypto words in the main UI; a "Details" sheet shows the raw audit for the curious.
- **Fonts:** bundled via `@fontsource` (Fredoka for titles and numbers, Nunito for text). **Icon:** a frog face peeking over a padlock with a moon behind, `color #7cc576`, `background #1f3b4d`.

## 9. Sound

All WebAudio synthesis, rendered once with `OfflineAudioContext` and cached. No `AudioContext` before the first gesture (the "Join the pond" button); mute and a volume slider stored per device (`lockcroak.mute`, `lockcroak.vol`).

- **UI and table:** padlock click (short filtered noise + metallic ping), jar shake (glassy rattle, granular noise bursts through a resonant band-pass), key turn (two soft ticks), card flip (paper swish), pebble plinks (pitched sine with fast decay, one per hopping pebble, panned to the pad), check knock (wood block), fold (soft leaf rustle).
- **Frogs:** each frog has its own croak pitch and a little "ribbit" on win; a nervous gulp when the dragonfly turns orange (only on your own turn).
- **Verdict:** a rising four-note marimba for "all green", a low wobbly bloop for a red lock.
- **Bed:** a quiet night-pond loop (crickets as filtered noise pulses, a slow pad chord), never louder than −24 dB relative to UI sounds, off by default on phones.
- **Rules:** clip peaks ≤ −1 dBFS, 30 Hz high-pass, resume on every gesture, suspend when hidden.

---

## 10. Code shape

```
packages/cards/src/  group.ts (ristretto helpers, encode/decode with checks), hash.ts (domain-separated Fiat-Shamir,
                     hashToRistretto), keys.ts (keygen from given bytes, Schnorr prove/verify, aggregate),
                     elgamal.ts (mask/remask/unmask), shuffle.ts (HKDF seed -> perm + scalars, commit, apply),
                     share.ts (Chaum-Pedersen prove/verify), deck.ts (card points + index table),
                     transcript.ts (types), verify.ts (verifyHand), index.ts   -- no DOM, no Math.random, no Date
packages/sim/src/    types.ts, cards.ts, evaluator.ts (7-card), betting.ts (min-raise, all-in reopen rule),
                     pots.ts (side pots, odd chips), table.ts (fold of the event chain: seats, hands, timeouts,
                     voids, forfeits, refills, bans), parse.ts (all parse*), digest.ts (build/fit/parse/merge),
                     bots.ts (pure bot policy by tier, seeded), progress.ts (XP, levels, unlocks, ponds, stars),
                     medals.ts, gallery.ts (bluff detection), rng.ts, hash.ts (FNV state hash)
apps/widget/src/     main.ts, clock.ts, state.ts (Store), proto.ts (drives the client side of the protocol:
                     keys, shuffles, shares, reveals, claims, with persisted per-hand secrets in sessionStorage),
                     net/{room,sync,power,capabilities,marcade}.ts, practice.ts (local bots on LocalRoom),
                     render/{pond,frogs,cards,jar,pebbles}.ts, ui/{app,actions,board,explainer,audit}.ts,
                     audio/{engine,synth}.ts, i18n.ts (typed: a missing DE key fails tsc)
e2e/                 standalone Playwright: local.spec.ts (3 tabs: full hand, side pot, timeout claim, void + forfeit,
                     audit green, tampered client red), practice.spec.ts, sizes.spec.ts, element.spec.ts (real Element
                     2-3 players plain + E2EE, late join, reload mid-hand)
SECURITY.md          guarantees and non-guarantees (below)
```

**SECURITY.md must say:** no frog alone, nor any group short of all frogs, can see a card that is not meant for it; a frog that swaps or forges cards or shares is always caught at the audit, and the hand is voided with a forfeit, so it can see or spoil at most one hand and never keep winnings. Not covered: collusion outside the game (side chat, call, sitting together), a compromised device or modified client leaking its own cards, the homeserver dropping, delaying or reordering events or skewing timestamps, deliberate stalling (only penalised), practice hands (bot keys are local), and the fact that the audit reveals mucked cards after each hand. Per-hand secrets are kept in `sessionStorage` so a reload mid-hand can continue; closing the app mid-hand leads to the void-and-forfeit rule.

---

## 11. What "done" means (v0.1)

All boxes in the playbook's "A new game is done when ..." list, plus:

- [ ] `npm test` green, including:
  - cards: Schnorr and Chaum-Pedersen round trips; rejection of forged shares, a wrong joint key, swapped or replaced ciphertexts, replayed proofs from another hand/frog/card index, non-canonical scalars, invalid or identity points; shuffle recompute from seed is exact; a tampered shuffle and a wrong revealed `sk` are named by `verifyHand` with the right frog and step.
  - sim: the 7-card evaluator matches an exhaustive table (all 133,784,560 7-card hands counted per category, run in a dedicated test or tool, plus pinned known hands and tie-breaks); side pots and odd chips for pinned all-in permutations with 2-6 frogs; min-raise and the short all-in reopen rule; heads-up blind order; deterministic replay of a full recorded 6-frog transcript to the same state hash; the fold gives the same result for any arrival order of a hand's events (first valid per slot); timeout claims before the deadline are ignored; void-and-forfeit and key-phase cancel give the exact stacks in §3.3; refill once per UTC day; hand start with wrong stacks is ignored; `parse*` rejects oversized and malformed input; digest merge is add-only and idempotent; level curve and pond stars as in §5.
  - benchmark: one 52-card shuffle (and its audit recompute) under 1.5 s and a 10-card share batch under 0.5 s on a throttled CPU profile (pinned as a soft test with a report).
- [ ] `npm run typecheck` and `npm run build -w @lockcroak/widget` green; `dist/` loads nothing from other hosts, CSP `script-src 'self' 'wasm-unsafe-eval'`, `base: "./"`.
- [ ] Three local tabs play a full hand to the audit with green locks; a dev-only "evil" flag (`?dev=evil-shuffle`, dev build only) makes one tab cheat and every tab shows its lock red, voids the hand and applies the forfeit; closing a tab mid-shuffle leads to the void-and-forfeit after the claim.
- [ ] Practice ponds 1-8 playable with stars and unlocks; medals reported once; progress `{stars 0..3, level}`.
- [ ] Bluff Gallery, pond board and explainer present and translated.
- [ ] Every visible string in EN and DE ("du"), checked at 380x700 and 1280x720; reduced motion and mute keep it fully playable.
- [ ] Real Element, plain and E2EE rooms: 2-3 players play hands to the audit; a late joiner and a reload catch up via digest; no uncaught errors, no CSP violations.
- [ ] Original: own name, frogs, glints, jar and padlock ritual, art and sound in code; no poker-app or TV-show layout, names or sounds; play money only, no purchases.
- [ ] Nothing pushed, tagged, deployed or published. The cabinet integration (playbook Part C) follows as a separate step.
