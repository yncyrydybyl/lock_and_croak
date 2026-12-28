/**
 * Practice ponds: stars survive a reload (they used to be wiped), and a pond played all in every hand
 * runs to the end without a page error and without the picture freezing (the all-in runout used to
 * kill the Pixi ticker).
 */
import { expect, test } from "@playwright/test";
import { canvasHash, openTab, RESULTS } from "./lib";

test("practice stars are kept across a reload and open the next pond", async ({ browser }) => {
  const ctx = await browser.newContext();
  const t = await openTab(ctx, "Solo");
  await t.page.evaluate(() => localStorage.setItem("lockcroak.practice", JSON.stringify({ v: 1, stars: [3, 2, 0, 0, 0, 0, 0, 0], ts: Date.now() })));
  await t.page.reload();
  await expect(t.page.locator('[data-go="practice"]')).toContainText("5/24");
  await t.page.locator('[data-go="practice"]').click();
  await expect(t.page.locator('[data-pond="2"]')).toBeEnabled();
  await expect(t.page.locator('[data-pond="3"]')).toBeEnabled();
  await expect(t.page.locator('[data-pond="4"]')).toBeDisabled();
  expect(t.errors).toEqual([]);
  await ctx.close();
});

test("a pond played all in to the end: no page error, the pond keeps moving, the result is saved", async ({ browser }) => {
  test.slow();
  const ctx = await browser.newContext();
  const t = await openTab(ctx, "Solo");
  const p = t.page;
  await p.locator('[data-go="practice"]').click();
  await p.locator('[data-pond="1"]').click();
  await expect(p.locator(".tablebox")).toBeVisible();
  // a '+' on a free pad would promise a seat: practice draws none
  const over = p.locator(".modal-wrap h2", { hasText: "Pond finished" });
  const t0 = Date.now();
  while (!(await over.isVisible().catch(() => false)) && Date.now() - t0 < 300_000) {
    const raise = p.locator('#act [data-a="raise"]');
    const cc = p.locator('#act [data-a="cc"]');
    if (await raise.isVisible().catch(() => false)) {
      await raise.click().catch(() => undefined);
      await p.locator('#act [data-q="all"]').click({ timeout: 2000 }).catch(() => undefined);
      await p.locator('#act [data-a="go"]').click({ timeout: 2000 }).catch(() => undefined);
    } else if (await cc.isVisible().catch(() => false)) {
      await cc.click({ timeout: 2000 }).catch(() => undefined);
    }
    await p.waitForTimeout(250);
  }
  await expect(over).toBeVisible();
  await p.screenshot({ path: `${RESULTS}practice-pond-over.png` });
  // the pond is still alive after the all-in runouts
  const a = await canvasHash(p);
  await p.waitForTimeout(1500);
  expect(await canvasHash(p)).not.toBe(a);
  expect(t.errors).toEqual([]);
  // whatever was won is stored in a record that parses after a reload
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem("lockcroak.practice") ?? "null"));
  expect(saved?.v).toBe(1);
  const sum = (saved.stars as number[]).reduce((x, y) => x + y, 0);
  await p.reload();
  await expect(p.locator('[data-go="practice"]')).toContainText(`${sum}/24`);
  await ctx.close();
});
