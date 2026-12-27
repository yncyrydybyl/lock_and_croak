/**
 * "Now" for the widget. Dev-only `&clock=+90s` (or `-30s`, `+2m`) shifts it, to test timeouts and
 * claims in local tabs without waiting. Production builds ignore the parameter.
 */
export function parseClockShift(s: string | null): number {
  const m = /^([+-]?)(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec((s ?? "").trim());
  if (!m) return 0;
  const n = Number(m[2]) * ({ ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[(m[3] ?? "s") as "ms" | "s" | "m" | "h"]);
  return m[1] === "-" ? -n : n;
}

export function makeClock(q: URLSearchParams, dev: boolean): () => number {
  const shift = dev ? parseClockShift(q.get("clock")) : 0;
  return shift ? () => Date.now() + shift : () => Date.now();
}
