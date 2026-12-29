/**
 * m.room.power_levels (read only by default): may this user send a given state event?
 * Lets the store pick state or the timeline fallback for the frog profile up front, instead of a
 * 403 on the first save of every session. (Sorting Socks net/power.ts.)
 */
export type PowerLevels = Record<string, unknown>;

const int = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);

/** the sender and content of m.room.create (state key "") */
export interface CreateEvent { sender: string; content: Record<string, unknown> }

/**
 * Room versions with privileged creators (MSC4289, room version 12 and later, plus the
 * org.matrix.hydra.11 test version): the sender of m.room.create and every
 * `additional_creators` entry have infinite power and are NOT listed in power_levels.users.
 * Older versions: empty (the creator is a normal entry in power_levels.users).
 */
export function privilegedCreators(create: CreateEvent | null): Set<string> {
  const out = new Set<string>();
  if (!create) return out;
  const v = typeof create.content.room_version === "string" ? create.content.room_version : "1";
  const hydra = v === "org.matrix.hydra.11" || (/^\d+$/.test(v) && Number(v) >= 12);
  if (!hydra) return out;
  if (create.sender) out.add(create.sender);
  const more = create.content.additional_creators;
  if (Array.isArray(more)) for (const u of more) if (typeof u === "string" && u) out.add(u);
  return out;
}

export function userLevel(pl: PowerLevels, uid: string, creators?: ReadonlySet<string>): number {
  if (creators?.has(uid)) return Infinity;
  const users = (pl.users && typeof pl.users === "object" ? pl.users : {}) as Record<string, unknown>;
  return int(users[uid], int(pl.users_default, 0));
}

/** Level needed to send a state event of `type` (spec default for state_default is 50). */
export function stateLevel(pl: PowerLevels, type: string): number {
  const events = (pl.events && typeof pl.events === "object" ? pl.events : {}) as Record<string, unknown>;
  return int(events[type], int(pl.state_default, 50));
}

/** null = unknown (no power levels read): try and see. */
export function canSendState(pl: PowerLevels | null, uid: string, type: string, creators?: ReadonlySet<string>): boolean | null {
  if (creators?.has(uid)) return true;
  if (!pl) return null;
  return userLevel(pl, uid) >= stateLevel(pl, type);
}

/**
 * Show "Let everyone save their frog"? When members by default cannot save it as state and I may
 * change the power levels (a v12 creator always may). Not "when I myself cannot save": an admin or
 * creator can, and the button is for everybody else.
 */
export function canOpenState(pl: PowerLevels | null, uid: string, type: string, creators?: ReadonlySet<string>): boolean {
  if (!pl || !openStateFor(pl, type)) return false;
  if (int(pl.users_default, 0) >= stateLevel(pl, type)) return false;
  return userLevel(pl, uid, creators) >= stateLevel(pl, "m.room.power_levels");
}

/** The new power levels content that lets every member save `type` as state, or null when they already can. */
export function openStateFor(pl: PowerLevels, type: string): PowerLevels | null {
  if (stateLevel(pl, type) <= 0) return null;
  const events = (pl.events && typeof pl.events === "object" ? pl.events : {}) as Record<string, unknown>;
  return { ...pl, events: { ...events, [type]: 0 } };
}
