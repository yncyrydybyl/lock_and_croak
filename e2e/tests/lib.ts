/** Helpers for the local suites: tabs in local mode, real taps on the Pixi pads, page-error capture. */
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

export const RESULTS = new URL("../results/", import.meta.url).pathname;
mkdirSync(RESULTS, { recursive: true });

export interface Tab { page: Page; name: string; errors: string[] }

/** open a local-mode tab (tabs of one context share the BroadcastChannel and the localStorage log) */
export async function openTab(ctx: BrowserContext, name: string, extra = "", lang = "en"): Promise<Tab> {
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon/.test(m.text())) errors.push(m.text()); });
  await page.goto(`./?mode=local&name=${encodeURIComponent(name)}&lang=${lang}${extra}`);
  await expect(page.locator(".home, .tablebox").first()).toBeVisible();
  await page.waitForFunction(() => !!(window as any).lockcroak);
  return { page, name, errors };
}

/** tap a lily pad on the canvas (pad index in table order) */
export async function tapPad(page: Page, pad: number) {
  const p = await page.evaluate((n) => (window as any).lockcroak.app.pond.padScreen(n), pad);
  await page.mouse.click(p.x, p.y);
}

export async function joinAndSit(t: Tab, pad: number) {
  await t.page.bringToFront();
  await t.page.locator('[data-go="join"]').click();
  const sheet = t.page.locator(".modal-wrap [data-next]");
  // the first visit shows the padlock explainer (4 panels)
  await sheet.waitFor({ timeout: 4000 }).catch(() => undefined);
  for (let i = 0; i < 4 && (await sheet.isVisible().catch(() => false)); i++) await sheet.click();
  await expect(t.page.locator(".modal-wrap")).toHaveCount(0);
  await expect(t.page.locator(".tablebox")).toBeVisible();
  await tapPad(t.page, pad);
  await t.page.waitForFunction((n) => (window as any).lockcroak.store.table.pads[n] === (window as any).lockcroak.store.me, pad);
}

export const verdict = (p: Page) => p.evaluate(() => {
  const v = (window as any).lockcroak.store.lastVerdict();
  return v ? { kind: v.kind as string, offenders: v.offenders as string[], hand: v.hand as string } : null;
});

/** keep pressing Check/Call in every tab until a new verdict shows in the first one */
export async function playHand(tabs: Tab[], skip: Set<string> = new Set(), maxMs = 90_000) {
  const before = (await verdict(tabs[0]!.page))?.hand ?? null;
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    for (const t of tabs) {
      if (skip.has(t.name) || t.page.isClosed()) continue;
      const cc = t.page.locator('#act [data-a="cc"]');
      if (await cc.isVisible().catch(() => false)) {
        // only the front tab gets animation frames (Playwright's "stable" check needs them)
        await t.page.bringToFront();
        await cc.click({ timeout: 3000 }).catch(() => undefined);
      }
    }
    const v = await verdict(tabs[0]!.page);
    if (v && v.hand !== before) return v;
    await tabs[0]!.page.waitForTimeout(150);
  }
  throw new Error("the hand did not end");
}

/** canvas fingerprint from a real screenshot: changes while the pond is alive (fireflies, frogs) */
export async function canvasHash(p: Page): Promise<string> {
  const buf = await p.locator("#game canvas").screenshot();
  return createHash("sha256").update(buf).digest("hex").slice(0, 12);
}
