/**
 * EN/DE strings ("du" in German). Typed: `de` must have every key of `en`, so a missing German
 * string fails tsc. Precedence: ?lang= -> saved choice -> Element's clientLanguage -> browser -> en.
 * The UI never says "casino", "bet money" or "real money"; chips are glints / Glitzer.
 */
const en = {
  title: "Lock & Croak",
  tagline: "Hold'em on a moonlit pond. Nobody deals, nobody peeks.",
  join: "Join the pond",
  practice: "Practice ponds",
  practiceSub: "Play frog bots on your own",
  explainer: "Why nobody can peek",
  board: "Pond board",
  myFrog: "My frog",
  back: "Back",
  close: "Close",
  ok: "OK",
  glints: "glints",
  glintsN: "{n} glints",
  level: "Level {n}",
  xpTo: "{n} XP to level {l}",
  loading: "Getting the pond ready…",
  syncing: "Asking the pond what happened…",
  testJar: "Test jar: the real locks are still being built, so cards are not hidden yet. Fine for trying it out with friends.",
  playMoney: "Glints are shiny pebbles. They are worth nothing, cannot be bought and refill every day.",
  sound: "Sound",
  volume: "Volume",
  night: "Night sounds",
  deck4: "4-colour cards",
  language: "Language",
  settings: "Settings",

  // seats
  tapPad: "Tap a free lily pad to sit down",
  sit: "Sit here",
  leave: "Leave the table",
  sitOut: "Sit out",
  imBack: "I'm back",
  refill: "Daily refill",
  refillSub: "Back to 1000 glints, once a day",
  nextHand: "Next hand",
  waitFrogs: "Waiting for one more frog…",
  watching: "You are watching. Sit down for the next hand.",
  sittingOut: "You are sitting out",
  banned: "Your lock was red. You can join again in {n} hands.",
  busted: "Out of glints. The daily refill brings you back!",
  emptyPad: "Free",
  you: "you",
  away: "away",

  // phases
  "ph.keys": "Padlocks on… waiting for {who}",
  "ph.shuffle": "{who} is shaking the jar…",
  "ph.hole": "Turning keys for the cards…",
  "ph.flop": "Turning keys for the flop…",
  "ph.turn": "Turning keys for the turn…",
  "ph.river": "Turning keys for the river…",
  "ph.show": "Showdown! Opening the cards…",
  "ph.reveal": "The pond tells all…",
  "ph.bet": "{who} is thinking…",
  yourTurn: "Your turn!",
  hurry: "Hurry, the dragonfly is getting impatient!",
  newHand: "{who} opened a new hand",

  // actions
  fold: "Fold",
  check: "Check",
  call: "Call {n}",
  bet: "Bet {n}",
  raise: "Raise to {n}",
  allin: "All in",
  betBtn: "Bet…",
  raiseBtn: "Raise…",
  halfPot: "½ pot",
  pot: "Pot",
  confirm: "Go",
  toCall: "{n} to call",

  // results
  wins: "{who} wins {n}",
  winsWith: "{who} wins {n} with {hand}",
  winsMe: "You win {n}!",
  winsWithMe: "You win {n} with {hand}!",
  split: "Split pot",
  allGreen: "Every lock is green. Fair hand!",
  redLock: "{who}'s lock is red: {why}",
  cancelled: "Hand cancelled: {who} did not put a padlock on in time. No glints moved.",
  voided: "Hand voided: {who} {why}. Everyone else gets their glints back plus a share of the forfeit.",
  forfeit: "{who} lost {n} glints",
  details: "Details",
  auditTitle: "The pond tells all",
  auditSub: "Every frog showed its key and how it shook the jar. Your app checked every step itself.",
  auditOk: "checked, all fine",
  auditBad: "failed: {why}",
  auditCards: "Everybody's cards",
  bluffNew: "A bluff for the gallery! {who} won with {cards}.",
  hand: "Hand",

  "why.bad-key": "turned a fake key",
  "why.bad-shuffle": "shook the jar wrong",
  "why.bad-seed": "shook the jar differently than promised",
  "why.bad-share": "turned a fake key",
  "why.bad-card": "slipped a fake card into the jar",
  "why.timeout": "fell asleep",
  "why.missing": "never showed its key",
  "why.other": "broke the rules",

  // hand names
  "h.high": "{r} high",
  "h.pair": "Pair of {rs}",
  "h.twoPair": "Two pairs, {rs} and {rs2}",
  "h.trips": "Three {rs}",
  "h.straight": "Straight to the {r}",
  "h.flush": "Flush, {r} high",
  "h.fullHouse": "Full house, {rs} over {rs2}",
  "h.quads": "Four {rs}",
  "h.straightFlush": "Straight flush to the {r}",
  "h.royal": "Royal flush",
  ranks: "two,three,four,five,six,seven,eight,nine,ten,jack,queen,king,ace",
  ranksP: "twos,threes,fours,fives,sixes,sevens,eights,nines,tens,jacks,queens,kings,aces",

  // practice
  pond: "Pond {n}",
  pondBots: "{n} frog bots",
  pondBot: "1 frog bot",
  pondLocked: "Get a star on pond {n} first",
  practiceLabel: "Practice: bots on your device, nothing is sent to the room",
  pondHands: "Hand {n} of {m}",
  pondOver: "Pond finished!",
  pondStars0: "No star this time. You finished with {n} glints.",
  pondStarsN: "You finished with {n} glints.",
  starsHow: "1 star: finish with more than you started. 2 stars: double it. 3 stars: bust every bot.",
  again: "Play again",
  nextPond: "Next pond",
  quit: "Leave the pond",

  // board
  boardFrogs: "Frogs in this room",
  boardEmpty: "Nobody has played here yet. Be the first frog!",
  biggestPot: "Biggest pot",
  bestHand: "Best hand",
  honest: "Honest streak",
  handsPlayed: "Hands",
  gallery: "Bluff Gallery",
  galleryEmpty: "No bluffs yet. Win a pot with the worse cards and the pond will remember.",
  galleryItem: "{who} bluffed {victim} out of {n} glints",
  medals: "Medals",

  // my frog
  color: "Colour",
  hat: "Hat",
  lantern: "Lantern",
  lockedAt: "Level {n}",
  "c.0": "Pip", "c.1": "Bo", "c.2": "Moss", "c.3": "Lulu", "c.4": "Fennel", "c.5": "Dot",
  "hat.0": "No hat", "hat.1": "Lily bud", "hat.2": "Acorn cap", "hat.3": "Reed crown", "hat.4": "Beanie", "hat.5": "Flower", "hat.6": "Headphones",

  // explainer
  "ex.1t": "Everyone brings a padlock",
  "ex.1": "Each frog snaps its own coloured padlock onto the glass jar with all the cards inside.",
  "ex.2t": "Everyone shakes the jar",
  "ex.2": "One after another, each frog shakes the jar. After every shake, nobody knows where any card is, not even the frog who shook it.",
  "ex.3t": "A card needs every key",
  "ex.3": "A card only turns face up when every frog turns its key. Your own cards get every key but yours, and your key stays on your phone.",
  "ex.4t": "The pond tells all",
  "ex.4": "After the hand every frog shows its key and its shake. Your app checks everything. A cheater's lock glows red and it loses the hand.",
  exNext: "Next",
  exDone: "Got it!",

  // full screen
  "fs.enter": "Full screen",
  "fs.exit": "Leave full screen",
  "fs.max": "Make bigger",
  "fs.unmax": "Make smaller",
  "fs.how": "How to make it bigger",
  "fs.tipElement": "Pin the game (room info, then Extensions, then the pin), then use the maximise button in the game's header.",
  "fs.tipOther": "Your chat app already shows the game as big as it can.",
  "fs.askLayout": "This makes the game big for everyone in the room. Go ahead?",
  "fs.forbidden": "You may not change the room layout here.",

  // errors / misc
  sendFailed: "That did not reach the room. Trying again…",
  startFailed: "Could not start: {e}",
  medal: "Medal: {name}",
  levelUp: "Level {n}! Something new to wear.",
  openState: "Let everyone save their frog in this room",
};

export type Key = keyof typeof en;
type Dict = Record<Key, string>;

const de: Dict = {
  title: "Schloss & Quak",
  tagline: "Hold'em am Teich im Mondschein. Keiner teilt aus, keiner schummelt.",
  join: "Zum Teich",
  practice: "Übungsteiche",
  practiceSub: "Spiel allein gegen Frosch-Bots",
  explainer: "Warum keiner schummeln kann",
  board: "Teich-Tafel",
  myFrog: "Mein Frosch",
  back: "Zurück",
  close: "Schließen",
  ok: "OK",
  glints: "Glitzer",
  glintsN: "{n} Glitzer",
  level: "Stufe {n}",
  xpTo: "Noch {n} EP bis Stufe {l}",
  loading: "Der Teich wird vorbereitet…",
  syncing: "Ich frage den Teich, was passiert ist…",
  testJar: "Test-Glas: Die echten Schlösser werden noch gebaut, die Karten sind also noch nicht versteckt. Zum Ausprobieren mit Freunden reicht es.",
  playMoney: "Glitzer sind glänzende Kiesel. Sie sind nichts wert, man kann sie nicht kaufen und sie füllen sich jeden Tag auf.",
  sound: "Ton",
  volume: "Lautstärke",
  night: "Nachtgeräusche",
  deck4: "4-Farben-Karten",
  language: "Sprache",
  settings: "Einstellungen",

  tapPad: "Tipp auf ein freies Seerosenblatt, um dich zu setzen",
  sit: "Hier sitzen",
  leave: "Tisch verlassen",
  sitOut: "Pause machen",
  imBack: "Bin wieder da",
  refill: "Tägliche Auffüllung",
  refillSub: "Zurück auf 1000 Glitzer, einmal am Tag",
  nextHand: "Nächste Runde",
  waitFrogs: "Es fehlt noch ein Frosch…",
  watching: "Du schaust zu. Setz dich für die nächste Runde.",
  sittingOut: "Du machst Pause",
  banned: "Dein Schloss war rot. In {n} Runden darfst du wieder mitspielen.",
  busted: "Keine Glitzer mehr. Die tägliche Auffüllung holt dich zurück!",
  emptyPad: "Frei",
  you: "du",
  away: "weg",

  "ph.keys": "Schlösser dran… wir warten auf {who}",
  "ph.shuffle": "{who} schüttelt das Glas…",
  "ph.hole": "Die Schlüssel für die Karten werden gedreht…",
  "ph.flop": "Die Schlüssel für den Flop werden gedreht…",
  "ph.turn": "Die Schlüssel für den Turn werden gedreht…",
  "ph.river": "Die Schlüssel für den River werden gedreht…",
  "ph.show": "Showdown! Die Karten gehen auf…",
  "ph.reveal": "Der Teich verrät alles…",
  "ph.bet": "{who} überlegt…",
  yourTurn: "Du bist dran!",
  hurry: "Beeil dich, die Libelle wird ungeduldig!",
  newHand: "{who} hat eine neue Runde begonnen",

  fold: "Passen",
  check: "Schieben",
  call: "Mitgehen {n}",
  bet: "Setzen {n}",
  raise: "Erhöhen auf {n}",
  allin: "Alles rein",
  betBtn: "Setzen…",
  raiseBtn: "Erhöhen…",
  halfPot: "½ Topf",
  pot: "Topf",
  confirm: "Los",
  toCall: "{n} zum Mitgehen",

  wins: "{who} gewinnt {n}",
  winsWith: "{who} gewinnt {n} mit {hand}",
  winsMe: "Du gewinnst {n}!",
  winsWithMe: "Du gewinnst {n} mit {hand}!",
  split: "Geteilter Topf",
  allGreen: "Alle Schlösser sind grün. Faire Runde!",
  redLock: "Das Schloss von {who} ist rot: {why}",
  cancelled: "Runde abgebrochen: {who} hat das Schloss nicht rechtzeitig angebracht. Keine Glitzer wurden bewegt.",
  voided: "Runde ungültig: {who} {why}. Alle anderen bekommen ihre Glitzer zurück und einen Anteil der Strafe.",
  forfeit: "{who} hat {n} Glitzer verloren",
  details: "Details",
  auditTitle: "Der Teich verrät alles",
  auditSub: "Jeder Frosch hat seinen Schlüssel gezeigt und wie er das Glas geschüttelt hat. Deine App hat jeden Schritt selbst geprüft.",
  auditOk: "geprüft, alles gut",
  auditBad: "durchgefallen: {why}",
  auditCards: "Die Karten aller Frösche",
  bluffNew: "Ein Bluff für die Galerie! {who} hat mit {cards} gewonnen.",
  hand: "Runde",

  "why.bad-key": "hat einen falschen Schlüssel gedreht",
  "why.bad-shuffle": "hat das Glas falsch geschüttelt",
  "why.bad-seed": "hat anders geschüttelt als versprochen",
  "why.bad-share": "hat einen falschen Schlüssel gedreht",
  "why.bad-card": "hat eine falsche Karte ins Glas geschmuggelt",
  "why.timeout": "ist eingeschlafen",
  "why.missing": "hat seinen Schlüssel nie gezeigt",
  "why.other": "hat gegen die Regeln verstoßen",

  "h.high": "Höchste Karte {r}",
  "h.pair": "Ein Paar {rs}",
  "h.twoPair": "Zwei Paare, {rs} und {rs2}",
  "h.trips": "Drilling {rs}",
  "h.straight": "Straße bis {r}",
  "h.flush": "Flush, {r} hoch",
  "h.fullHouse": "Full House, {rs} über {rs2}",
  "h.quads": "Vierling {rs}",
  "h.straightFlush": "Straight Flush bis {r}",
  "h.royal": "Royal Flush",
  ranks: "Zwei,Drei,Vier,Fünf,Sechs,Sieben,Acht,Neun,Zehn,Bube,Dame,König,Ass",
  ranksP: "Zweien,Dreien,Vieren,Fünfen,Sechsen,Siebenen,Achten,Neunen,Zehnen,Buben,Damen,Könige,Asse",

  pond: "Teich {n}",
  pondBots: "{n} Frosch-Bots",
  pondBot: "1 Frosch-Bot",
  pondLocked: "Hol dir zuerst einen Stern auf Teich {n}",
  practiceLabel: "Übung: Bots auf deinem Gerät, nichts geht in den Raum",
  pondHands: "Runde {n} von {m}",
  pondOver: "Der Teich ist vorbei!",
  pondStars0: "Diesmal kein Stern. Du hast {n} Glitzer.",
  pondStarsN: "Du hast {n} Glitzer.",
  starsHow: "1 Stern: mit mehr aufhören als am Anfang. 2 Sterne: verdoppeln. 3 Sterne: alle Bots pleite machen.",
  again: "Nochmal",
  nextPond: "Nächster Teich",
  quit: "Teich verlassen",

  boardFrogs: "Frösche in diesem Raum",
  boardEmpty: "Hier hat noch keiner gespielt. Sei der erste Frosch!",
  biggestPot: "Größter Topf",
  bestHand: "Beste Hand",
  honest: "Ehrlich in Folge",
  handsPlayed: "Runden",
  gallery: "Bluff-Galerie",
  galleryEmpty: "Noch keine Bluffs. Gewinn einen Topf mit den schlechteren Karten und der Teich merkt es sich.",
  galleryItem: "{who} hat {victim} {n} Glitzer abgeblufft",
  medals: "Medaillen",

  color: "Farbe",
  hat: "Hut",
  lantern: "Laterne",
  lockedAt: "Stufe {n}",
  "c.0": "Pip", "c.1": "Bo", "c.2": "Moss", "c.3": "Lulu", "c.4": "Fennel", "c.5": "Dot",
  "hat.0": "Kein Hut", "hat.1": "Seerosenknospe", "hat.2": "Eichelhut", "hat.3": "Schilfkrone", "hat.4": "Mütze", "hat.5": "Blume", "hat.6": "Kopfhörer",

  "ex.1t": "Jeder bringt ein Schloss mit",
  "ex.1": "Jeder Frosch hängt sein eigenes buntes Schloss an das Glas, in dem alle Karten liegen.",
  "ex.2t": "Jeder schüttelt das Glas",
  "ex.2": "Ein Frosch nach dem anderen schüttelt das Glas. Danach weiß keiner mehr, wo welche Karte ist, nicht mal der Frosch, der geschüttelt hat.",
  "ex.3t": "Eine Karte braucht jeden Schlüssel",
  "ex.3": "Eine Karte geht erst auf, wenn jeder Frosch seinen Schlüssel dreht. Deine eigenen Karten bekommen alle Schlüssel außer deinem, und deiner bleibt auf deinem Handy.",
  "ex.4t": "Der Teich verrät alles",
  "ex.4": "Nach der Runde zeigt jeder Frosch seinen Schlüssel und sein Schütteln. Deine App prüft alles. Das Schloss eines Schummlers leuchtet rot und er verliert die Runde.",
  exNext: "Weiter",
  exDone: "Verstanden!",

  "fs.enter": "Vollbild",
  "fs.exit": "Vollbild beenden",
  "fs.max": "Größer machen",
  "fs.unmax": "Kleiner machen",
  "fs.how": "So wird es größer",
  "fs.tipElement": "Heft das Spiel an (Raum-Info, dann Erweiterungen, dann die Nadel) und nimm dann den Maximieren-Knopf oben im Spiel.",
  "fs.tipOther": "Deine Chat-App zeigt das Spiel schon so groß wie möglich.",
  "fs.askLayout": "Damit wird das Spiel für alle im Raum groß. Trotzdem?",
  "fs.forbidden": "Du darfst das Raum-Layout hier nicht ändern.",

  sendFailed: "Das ist nicht im Raum angekommen. Ich versuche es nochmal…",
  startFailed: "Start fehlgeschlagen: {e}",
  medal: "Medaille: {name}",
  levelUp: "Stufe {n}! Es gibt was Neues zum Anziehen.",
  openState: "Alle dürfen ihren Frosch in diesem Raum speichern",
};

const DICTS = { en, de } as const;
export type Lang = keyof typeof DICTS;
let lang: Lang = "en";
const listeners = new Set<() => void>();
const LS = "lockcroak.lang";

const norm = (l?: string | null): Lang | null => {
  const s = (l ?? "").toLowerCase().slice(0, 2);
  return s === "de" ? "de" : s === "en" ? "en" : null;
};
const saved = () => { try { return localStorage.getItem(LS); } catch { return null; } };

export function initLang(q: URLSearchParams) {
  lang = norm(q.get("lang")) ?? norm(saved()) ?? norm(q.get("clientLanguage")) ?? norm(navigator.languages?.[0] ?? navigator.language) ?? "en";
  document.documentElement.lang = lang;
}

export function setLang(l: Lang) {
  lang = l;
  try { localStorage.setItem(LS, l); } catch { /* ignore */ }
  document.documentElement.lang = l;
  listeners.forEach((f) => f());
}

export function onClientLanguage(l?: string) {
  if (saved()) return;
  const n = norm(l);
  if (n && n !== lang) { lang = n; document.documentElement.lang = n; listeners.forEach((f) => f()); }
}

export const onLang = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
export const getLang = () => lang;

export function t(k: Key, vars: Record<string, string | number> = {}): string {
  const s = DICTS[lang][k] ?? en[k] ?? k;
  return s.replace(/\{(\w+)\}/g, (_, v: string) => String(vars[v] ?? ""));
}

/** for keys built at runtime (fault reasons, colours); falls back to `fallback` */
export function tk(k: string, vars: Record<string, string | number> = {}, fallback?: Key): string {
  if (k in en) return t(k as Key, vars);
  return fallback ? t(fallback, vars) : k;
}

/** "Two pairs, kings and fives" from a hand category and its tie-break ranks */
export function handName(cat: number, ranks: readonly number[]): string {
  const r = t("ranks").split(","), p = t("ranksP").split(",");
  const a = ranks[0] ?? 0, b = ranks[1] ?? 0;
  const names = ["h.high", "h.pair", "h.twoPair", "h.trips", "h.straight", "h.flush", "h.fullHouse", "h.quads", "h.straightFlush"] as const;
  if (cat === 8 && a === 12) return t("h.royal");
  const key = names[cat] ?? "h.high";
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const out = t(key, { r: r[a] ?? "", rs: p[a] ?? "", rs2: p[b] ?? "" });
  return cap(out);
}
