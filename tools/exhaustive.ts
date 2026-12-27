/**
 * Counts every one of the 133,784,560 seven-card hands per category with the sim's evaluator and
 * compares with the known table. Takes a minute or two: `npm run exhaustive`.
 * The vitest suite runs the same check when EXHAUSTIVE=1 is set.
 */
import { exhaustive7, SEVEN_CARD_COUNTS } from "../packages/sim/test/exhaustive";

const t0 = performance.now();
const counts = exhaustive7();
const ms = performance.now() - t0;
const names = ["high card", "pair", "two pairs", "three of a kind", "straight", "flush", "full house", "four of a kind", "straight flush"];
let ok = true;
counts.forEach((n, i) => {
  const want = SEVEN_CARD_COUNTS[i]!;
  if (n !== want) ok = false;
  console.log(`${names[i]!.padEnd(16)} ${String(n).padStart(10)} ${n === want ? "ok" : "WANT " + want}`);
});
console.log(`total ${counts.reduce((a, b) => a + b, 0)} in ${(ms / 1000).toFixed(1)} s: ${ok ? "PASS" : "FAIL"}`);
process.exit(ok ? 0 : 1);
