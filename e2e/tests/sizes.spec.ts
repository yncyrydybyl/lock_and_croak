/**
 * Every screen at 380x700 (phone) and 1280x720 (desktop), English and German: nothing overflows
 * sideways, the main buttons are fully on screen, and screenshots land in e2e/results/.
 */
import { expect, test, type Page } from "@playwright/test";
import { RESULTS } from "./lib";

const SIZES = [{ w: 380, h: 700, n: "phone" }, { w: 1280, h: 720, n: "desktop" }] as const;

async function onScreen(p: Page, sel: string) {
  const box = await p.locator(sel).first().boundingBox();
  expect(box, sel).not.toBeNull();
  const vp = p.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 0.5);
  expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height + 0.5);
}
const noSideScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

for (const s of SIZES) {
  for (const lang of ["en", "de"] as const) {
    test(`${s.n} ${s.w}x${s.h} ${lang}: home, how to play, my frog, a practice table`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h } });
      const p = await ctx.newPage();
      const errors: string[] = [];
      p.on("pageerror", (e) => errors.push(String(e)));
      await p.goto(`./?mode=local&name=Frog%20${lang === "de" ? "123" : "456"}&lang=${lang}`);
      await expect(p.locator(".home")).toBeVisible();
      await onScreen(p, '[data-go="join"]');
      expect(await noSideScroll(p)).toBe(true);
      // the generated name speaks the UI language
      await expect(p.locator('[data-go="join"] small')).toContainText(lang === "de" ? "Frosch" : "Frog");
      await p.screenshot({ path: `${RESULTS}size-${s.n}-${lang}-01-home.png` });

      await p.locator('[data-go="how"]').click();
      await expect(p.locator(".how-sheet ol.ranks li")).toHaveCount(10);
      await p.screenshot({ path: `${RESULTS}size-${s.n}-${lang}-02-howto.png` });
      await p.locator(".modal-wrap [data-close]").click();
      await expect(p.locator(".modal-wrap")).toHaveCount(0);

      await p.locator('[data-go="frog"]').click();
      await expect(p.locator(".medals li")).toHaveCount(10);
      await p.screenshot({ path: `${RESULTS}size-${s.n}-${lang}-03-myfrog.png` });
      await p.locator(".modal-wrap [data-close]").click();
      await expect(p.locator(".modal-wrap")).toHaveCount(0);

      await p.locator('[data-go="practice"]').click();
      await p.locator('[data-pond="1"]').click();
      const fold = p.locator('#act [data-a="fold"]');
      await expect(fold).toBeVisible({ timeout: 30_000 });
      for (const sel of ['#act [data-a="fold"]', '#act [data-a="cc"]']) await onScreen(p, sel);
      expect(await noSideScroll(p)).toBe(true);
      await p.screenshot({ path: `${RESULTS}size-${s.n}-${lang}-04-table.png` });
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }
}
