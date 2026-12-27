import { describe, expect, test } from "vitest";
import { CAT, catOfScore, evaluate, parseCards as P, score, cardStr } from "../src";

const sc = (s: string) => score(P(s));

describe("evaluator", () => {
  test("all 2,598,960 five-card hands fall into the known categories", () => {
    const counts = new Array(9).fill(0);
    const h = [0, 0, 0, 0, 0];
    for (let a = 0; a < 52; a++)
      for (let b = a + 1; b < 52; b++)
        for (let c = b + 1; c < 52; c++)
          for (let d = c + 1; d < 52; d++)
            for (let e = d + 1; e < 52; e++) {
              h[0] = a; h[1] = b; h[2] = c; h[3] = d; h[4] = e;
              counts[catOfScore(score(h))]++;
            }
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
  });

  test("pinned hands", () => {
    expect(evaluate(P("As Ks Qs Js Ts 2d 3c")).cat).toBe(CAT.straightFlush);
    expect(evaluate(P("As 2s 3s 4s 5s Kd Kc")).ranks).toEqual([3]);
    expect(evaluate(P("Ah Ad Ac As 2d 3c 9h")).cat).toBe(CAT.quads);
    expect(evaluate(P("Kh Kd Kc 5s 5d 9c 9h")).ranks).toEqual([11, 7]); // kings full of nines
    expect(evaluate(P("Kh Kd Kc 5s 5d 5c 2h")).ranks).toEqual([11, 3]); // two trips: kings full of fives
    expect(evaluate(P("2h 7h 9h Jh Ah Kd Kc")).cat).toBe(CAT.flush);
    expect(evaluate(P("Ah 2d 3c 4s 5h Kd Qc")).cat).toBe(CAT.straight);
    expect(evaluate(P("Ah 2d 3c 4s 5h 6d Qc")).ranks).toEqual([4]); // six-high, not the wheel
    expect(evaluate(P("Qh Qd Qc 4s 5h 9d 2c")).cat).toBe(CAT.trips);
    expect(evaluate(P("Kh Kd 5c 5s 9h 9d 2c")).ranks).toEqual([11, 7, 3]); // three pairs: kings, nines, five kicker
    expect(evaluate(P("Kh Kd 5c 7s 9h Jd 2c")).cat).toBe(CAT.pair);
    expect(evaluate(P("Kh 3d 5c 7s 9h Jd 2c")).ranks).toEqual([11, 9, 7, 5, 3]);
  });

  test("best five cards are the hand", () => {
    const v = evaluate(P("Kh Kd Kc 5s 5d 9c 9h"));
    expect(v.best.map(cardStr).sort()).toEqual(["9c", "9h", "Kc", "Kd", "Kh"].sort());
    const w = evaluate(P("As 2s 3s 4s 5s Kd Kc"));
    expect(w.best.map(cardStr)).toEqual(["5s", "4s", "3s", "2s", "As"]);
    const f = evaluate(P("2h 7h 9h Jh Ah Kh Kc"));
    expect(f.best.map(cardStr)).toEqual(["Ah", "Kh", "Jh", "9h", "7h"]);
    for (const s of ["Ah 2d 3c 4s 5h Kd Qc", "Qh Qd Qc 4s 5h 9d 2c", "Kh 3d 5c 7s 9h Jd 2c"]) {
      const e = evaluate(P(s));
      expect(score(e.best)).toBe(e.score);
    }
  });

  test("tie-breaks and kickers", () => {
    expect(sc("Ah Ad Kc Qs Jh 3d 2c")).toBeGreaterThan(sc("Ah Ad Kc Qs Th 3d 2c"));
    expect(sc("As Ks Qs Js 9s 2d 3c")).toBe(sc("Ah Kh Qh Jh 9h 2d 3c")); // suits never break ties
    expect(sc("6h 2d 3c 4s 5h Kd Qc")).toBeGreaterThan(sc("Ah 2d 3c 4s 5h Kd Qc"));
    expect(sc("Th Td 9c 9s 2h 2d Ac")).toBe(sc("Th Td 9c 9s Ah 3d 4c")); // board two pairs, ace kicker
    expect(sc("Ah Kh Qh Jh Th 9c 8c")).toBeGreaterThan(sc("Kh Qh Jh Th 9h 8c 7c"));
    expect(sc("Kc Kd Kh Ks 5d 6c 2h")).toBeGreaterThan(sc("2c 2d 2h 2s Ad 3c 4h"));
    expect(sc("3h 3d 3c 2s 2h 4d 5c")).toBeGreaterThan(sc("Ah Kh Qh Jh 9h 2c 3c")); // full house > flush
  });

  test("rejects too few or too many cards", () => {
    expect(() => score([1, 2, 3, 4])).toThrow();
    expect(() => score([1, 2, 3, 4, 5, 6, 7, 8])).toThrow();
  });
});

describe.runIf((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.EXHAUSTIVE === "1")("exhaustive", () => {
  test("all 133,784,560 seven-card hands", async () => {
    const { exhaustive7, SEVEN_CARD_COUNTS } = await import("./exhaustive");
    expect(exhaustive7()).toEqual(SEVEN_CARD_COUNTS);
  }, 900_000);
});
