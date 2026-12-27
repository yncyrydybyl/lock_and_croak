/**
 * Seeded randomness for the sim. Never use Math.random or Date in packages/sim: every client must
 * compute the same thing from the same inputs. The state is a plain `{rng}` field so it can live
 * inside serialisable state.
 */
export interface RngState {
  rng: number;
}

/** mulberry32 step on a state object, returns [0, 1). */
export function rnd(s: RngState): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** integer in [0, n) */
export const rint = (s: RngState, n: number): number => Math.floor(rnd(s) * n);

/** Scramble a small seed so seeds 1, 2, 3 do not give correlated streams. */
export function mixSeed(seed: number): number {
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) | 0;
}

export interface Rng {
  next(): number;
  int(n: number): number;
  pick<T>(a: readonly T[]): T;
  state: RngState;
}

export function createRng(seed: number): Rng {
  const state: RngState = { rng: mixSeed(seed) };
  return {
    state,
    next: () => rnd(state),
    int: (n) => rint(state, n),
    pick: <T>(a: readonly T[]) => a[rint(state, a.length)] as T,
  };
}

/** Fisher-Yates on a copy. */
export function shuffled<T>(a: readonly T[], s: RngState): T[] {
  const out = a.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rint(s, i + 1);
    const t = out[i] as T;
    out[i] = out[j] as T;
    out[j] = t;
  }
  return out;
}
