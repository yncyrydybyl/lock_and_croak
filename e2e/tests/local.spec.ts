/**
 * Three local tabs (?mode=local&name=A/B/C) on the real jar: a full hand to the audit with green
 * locks, an evil tab that every tab catches, and a frog that closed its tab (claim after the timeout).
 */
import { expect, test } from "@playwright/test";
import { joinAndSit, openTab, playHand, RESULTS, verdict, type Tab } from "./lib";

async function three(browser: import("@playwright/test").Browser, evil: Partial<Record<"A" | "B" | "C", string>> = {}) {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 820 } });
  const tabs: Tab[] = [];
  for (const [i, n] of (["A", "B", "C"] as const).entries()) {
    const t = await openTab(ctx, n, evil[n] ? `&dev=${evil[n]}` : "");
    await joinAndSit(t, i * 2);
    tabs.push(t);
  }
  return { ctx, tabs };
}

async function startHand(t: Tab) {
  const next = t.page.locator('#act [data-a="next"]');
  await expect(next).toBeEnabled();
  await next.click();
}

test("three tabs play a full hand to the audit: every lock green, the same verdict everywhere", async ({ browser }) => {
  const { ctx, tabs } = await three(browser);
  await startHand(tabs[0]!);
  // nobody sees anybody else's cards during the hand: each tab knows only its own hole cards
  await tabs[0]!.page.waitForFunction(() => (window as any).lockcroak.proto.hole()?.length === 2, null, { timeout: 30_000 });
  const holes = await Promise.all(tabs.map((t) => t.page.evaluate(() => (window as any).lockcroak.proto.hole())));
  expect(new Set(holes.flat()).size).toBe(6);
  const v = await playHand(tabs);
  expect(v.kind).toBe("ok");
  for (const t of tabs) {
    await expect.poll(() => verdict(t.page)).toEqual(v);
    await expect(t.page.locator("#act .result")).toContainText("Every lock is green");
    await t.page.screenshot({ path: `${RESULTS}local-${t.name}-audit.png` });
  }
  for (const t of tabs) expect(t.errors).toEqual([]);
  await ctx.close();
});

test("an evil tab (?dev=evil-shuffle) is caught by every tab: red lock, void, forfeit", async ({ browser }) => {
  const { ctx, tabs } = await three(browser, { B: "evil-shuffle" });
  await startHand(tabs[0]!);
  const v = await playHand(tabs);
  expect(v.kind).toBe("void-audit");
  expect(v.offenders).toEqual(["@b:local"]);
  for (const t of tabs) {
    await expect.poll(() => verdict(t.page)).toEqual(v);
    await expect(t.page.locator("#act .result")).toContainText(/lock is red/);
    await t.page.screenshot({ path: `${RESULTS}local-evil-${t.name}.png` });
  }
  const stacks = await tabs[0]!.page.evaluate(() => (window as any).lockcroak.store.table.stacks);
  expect(Object.values(stacks as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(3000);
  expect(stacks["@b:local"]).toBeLessThan(1000);
  await ctx.close();
});

test("a frog that closed its tab: after the timeout a claim cancels the hand and it sits out", async ({ browser }) => {
  test.slow();
  const { ctx, tabs } = await three(browser);
  await tabs[2]!.page.close();
  await startHand(tabs[0]!);
  const live = tabs.slice(0, 2);
  // key wait 30 s + 15 s grace + up to 5 s jitter
  await expect.poll(() => verdict(live[0]!.page), { timeout: 80_000, intervals: [2000] }).toMatchObject({ kind: "cancel", offenders: ["@c:local"] });
  const out = await live[0]!.page.evaluate(() => (window as any).lockcroak.store.table.out["@c:local"]);
  expect(out).toBe(true);
  for (const t of live) expect(t.errors).toEqual([]);
  await ctx.close();
});

test("heads-up: the frog on the top pad keeps its name and glints clear, and a reload mid-hand lands back at the table", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 820 } });
  const A = await openTab(ctx, "A");
  await joinAndSit(A, 0);
  const B = await openTab(ctx, "B");
  await joinAndSit(B, 3);
  await startHand(A);
  await expect(A.page.locator('#act [data-a="cc"], #act .hint')).not.toHaveCount(0);
  await A.page.waitForFunction(() => (window as any).lockcroak.store.table.hand?.phase === "bet", null, { timeout: 30_000 });
  await A.page.bringToFront();
  await A.page.waitForTimeout(800);
  await A.page.screenshot({ path: `${RESULTS}local-headsup-A-table.png` });
  // the top pad's small cards and bet sit beside it, not over its name: the toasts start below its labels
  const band = await A.page.evaluate(() => (window as any).lockcroak.app.pond.toastBand());
  const top = await A.page.evaluate(() => (window as any).lockcroak.app.pond.padScreen(3));
  expect(band.top).toBeGreaterThan(top.y + 30);
  // reload B in the middle of the hand: it comes back to the table, not the home menu
  await B.page.reload();
  await expect(B.page.locator(".tablebox")).toBeVisible({ timeout: 20_000 });
  const v = await playHand([A, B]);
  expect(v.kind).toBe("ok");
  await B.page.bringToFront();
  await B.page.screenshot({ path: `${RESULTS}local-headsup-B-after-reload.png` });
  for (const t of [A, B]) expect(t.errors).toEqual([]);
  await ctx.close();
});

test("a seated frog on the home screen sees that a hand runs and that it is its turn, even with the rules open", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 820 } });
  const a = await openTab(ctx, "A"), b = await openTab(ctx, "B");
  await joinAndSit(a, 0);
  await joinAndSit(b, 2);
  // B taps back to home and opens the rules
  await b.page.bringToFront();
  await b.page.locator('[data-act="back"]').click();
  const bigB = b.page.locator('.home [data-go="join"]');
  await expect(bigB).toContainText("Back to the table");
  await expect(bigB).toContainText("You sit at the table");
  await a.page.bringToFront();
  await startHand(a);
  await b.page.bringToFront();
  await expect(bigB).toContainText(/A hand is running|Your turn!/, { timeout: 30_000 });
  await b.page.locator('[data-go="how"]').click();
  await expect(b.page.locator(".modal-wrap")).toBeVisible();
  // A plays along until it is B's turn: B hears it and reads a toast above the rules sheet
  const t0 = Date.now();
  while (!(await b.page.locator(".home-toasts .toast").isVisible().catch(() => false)) && Date.now() - t0 < 60_000) {
    const cc = a.page.locator('#act [data-a="cc"]');
    if (await cc.isVisible().catch(() => false)) { await a.page.bringToFront(); await cc.click({ timeout: 3000 }).catch(() => undefined); await b.page.bringToFront(); }
    await b.page.waitForTimeout(200);
  }
  await expect(b.page.locator(".home-toasts .toast")).toContainText("Your turn at the table");
  await b.page.screenshot({ path: `${RESULTS}local-home-turn-toast.png` });
  await b.page.locator(".modal-wrap [data-close]").click();
  await expect(bigB).toContainText("Your turn!");
  await expect(bigB).toHaveClass(/sun/);
  await b.page.screenshot({ path: `${RESULTS}local-home-turn.png` });
  await bigB.click();
  await expect(b.page.locator('#act [data-a="cc"]')).toBeVisible();
  for (const t of [a, b]) expect(t.errors).toEqual([]);
  await ctx.close();
});
