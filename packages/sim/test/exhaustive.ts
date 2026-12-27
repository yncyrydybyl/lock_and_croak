import { catOfScore, score } from "../src";

/** known counts of all 7-card hands per category (high card .. straight flush) */
export const SEVEN_CARD_COUNTS = [23294460, 58627800, 31433400, 6461620, 6180020, 4047644, 3473184, 224848, 41584];

export function exhaustive7(): number[] {
  const counts = new Array(9).fill(0) as number[];
  const h = [0, 0, 0, 0, 0, 0, 0];
  for (let a = 0; a < 52; a++)
    for (let b = a + 1; b < 52; b++)
      for (let c = b + 1; c < 52; c++)
        for (let d = c + 1; d < 52; d++)
          for (let e = d + 1; e < 52; e++)
            for (let f = e + 1; f < 52; f++)
              for (let g = f + 1; g < 52; g++) {
                h[0] = a; h[1] = b; h[2] = c; h[3] = d; h[4] = e; h[5] = f; h[6] = g;
                counts[catOfScore(score(h))]!++;
              }
  return counts;
}
