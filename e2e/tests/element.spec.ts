/**
 * Real Element, plain and E2EE rooms (GAME.md §11): 2 players play a hand to a green audit on the real
 * jar, a late joiner catches up via the digest, and a reload mid-hand lands back at the table.
 *
 * Skipped unless LC_ELEMENT=1. It needs, at runtime and never printed or stored:
 *   LC_HS              homeserver base URL (client-server API)
 *   LC_ELEMENT_URL     Element Web base URL
 *   LC_ACCOUNTS        path to a JSON file {users: {a|b|c: {localpart, user_id, password, access_token}}}
 *   LC_WIDGET_BASE     widget URL the browsers can load (default: this suite's dev server,
 *                      http://localhost:5186/, which Chrome lets an https Element frame)
 * The dev build exposes window.lockcroak inside the widget frame.
 */
import { expect, test, type Browser, type Frame, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { RESULTS } from "./lib";

const ON = process.env.LC_ELEMENT === "1";
const HS = process.env.LC_HS ?? "";
const ELEMENT = process.env.LC_ELEMENT_URL ?? "";
const WIDGET_BASE = process.env.LC_WIDGET_BASE ?? `http://localhost:${process.env.LC_PORT ?? 5186}/`;
const WIDGET_URL = WIDGET_BASE + "?widgetId=$matrix_widget_id&userId=$matrix_user_id&roomId=$matrix_room_id&displayName=$matrix_display_name&clientLanguage=$org.matrix.msc2873.client_language";

interface Acct { localpart: string; user_id: string; password: string; access_token: string }
const accounts = (): Record<string, Acct> => (JSON.parse(readFileSync(process.env.LC_ACCOUNTS ?? "", "utf8")) as { users: Record<string, Acct> }).users;

async function cs<T = unknown>(a: Acct, path: string, method = "GET", body?: unknown): Promise<T> {
  for (let i = 0; ; i++) {
    const r = await fetch(`${HS}/_matrix/client/v3${path}`, { method, headers: { Authorization: `Bearer ${a.access_token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const txt = await r.text();
    if (r.status === 429 && i < 8) { await new Promise((res) => setTimeout(res, Number(/"retry_after_ms":(\d+)/.exec(txt)?.[1] ?? 1000) + 200)); continue; }
    if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}`);
    return (txt ? JSON.parse(txt) : {}) as T;
  }
}

async function makeRoom(owner: Acct, others: Acct[], encrypted: boolean): Promise<string> {
  const initial_state: object[] = [{ type: "m.room.history_visibility", state_key: "", content: { history_visibility: "joined" } }];
  if (encrypted) initial_state.push({ type: "m.room.encryption", state_key: "", content: { algorithm: "m.megolm.v1.aes-sha2" } });
  const { room_id } = await cs<{ room_id: string }>(owner, "/createRoom", "POST", { name: `Lock & Croak e2e ${encrypted ? "E2EE" : "plain"}`, preset: "private_chat", invite: others.map((o) => o.user_id), initial_state });
  await cs(owner, `/rooms/${encodeURIComponent(room_id)}/state/im.vector.modular.widgets/lock-and-croak`, "PUT", {
    type: "m.custom", url: WIDGET_URL, name: "Lock & Croak", id: "lock-and-croak", creatorUserId: owner.user_id, waitForIframeLoad: true, data: { title: "Lock & Croak" },
  });
  return room_id;
}

interface Player { acct: Acct; page: Page; frame?: Frame; errors: string[] }

async function player(browser: Browser, acct: Acct): Promise<Player> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const p: Player = { acct, page, errors: [] };
  page.on("console", (m) => { if (m.type() === "error" && m.location()?.url?.startsWith(WIDGET_BASE)) p.errors.push(m.text().slice(0, 300)); });
  page.on("pageerror", (e) => p.errors.push(String(e).slice(0, 300)));
  return p;
}

async function login(p: Player) {
  const { page, acct } = p;
  await page.goto(`${ELEMENT}/#/login`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /continue|sign in/i }).first().click({ timeout: 20_000 }).catch(() => undefined);
  const user = page.locator('input[name="username"]');
  if (await user.waitFor({ timeout: 30_000 }).then(() => true).catch(() => false)) {
    await user.fill(acct.localpart);
    await page.locator('input[name="password"]').fill(acct.password);
    await page.locator('button[type="submit"]').first().click();
    const consent = page.getByRole("button", { name: /continue|allow|authori/i }).first();
    if (await consent.isVisible({ timeout: 6000 }).catch(() => false)) await consent.click().catch(() => undefined);
  }
  await page.waitForURL((u) => u.toString().startsWith(ELEMENT), { timeout: 60_000 });
  const skip = page.locator('[aria-label="Skip verification for now"], .mx_CompleteSecurity_skip').first();
  if (await skip.isVisible({ timeout: 8000 }).catch(() => false)) {
    await skip.click().catch(() => undefined);
    await page.getByRole("button", { name: /verify later/i }).first().click({ timeout: 3000 }).catch(() => undefined);
  }
}

async function approve(page: Page) {
  for (let r = 0; r < 4; r++) {
    let any = false;
    const dlg = page.locator(".mx_WidgetCapabilitiesPromptDialog, [role=dialog]:has-text('Approve widget permissions')").first();
    if (await dlg.isVisible({ timeout: 500 }).catch(() => false)) {
      await dlg.getByText(/remember/i).first().click({ timeout: 500 }).catch(() => undefined);
      await dlg.getByRole("button", { name: /approve/i }).first().click().catch(() => undefined);
      any = true;
    }
    const cont = page.locator(".mx_AppPermission button, .mx_AppTile button:has-text('Continue')").first();
    if (await cont.isVisible({ timeout: 500 }).catch(() => false)) { await cont.click().catch(() => undefined); any = true; }
    if (!any) return;
  }
}

async function openWidget(p: Player, room: string): Promise<Frame> {
  const { page } = p;
  await page.goto(`${ELEMENT}/#/room/${room}`, { waitUntil: "domcontentloaded" });
  const accept = page.getByRole("button", { name: /^accept$|^join$/i }).first();
  if (await accept.isVisible({ timeout: 5000 }).catch(() => false)) await accept.click().catch(() => undefined);
  if (!(await page.locator(".mx_AppTile").first().isVisible({ timeout: 4000 }).catch(() => false))) {
    await page.locator('[aria-label="Room info"]').first().click({ timeout: 8000 }).catch(() => undefined);
    await page.getByText(/^Extensions$/).first().click({ timeout: 6000 }).catch(() => undefined);
    await page.locator(".mx_ExtensionsCard_app_pinToggle").first().click({ timeout: 6000 }).catch(() => undefined);
  }
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    await approve(page);
    const f = page.frames().find((x) => x.url().startsWith(WIDGET_BASE));
    if (f && (await f.evaluate(() => !!(window as any).lockcroak).catch(() => false))) { p.frame = f; return f; }
    await page.waitForTimeout(700);
  }
  throw new Error(`${p.acct.localpart}: the widget did not load`);
}

const inW = <T>(p: Player, fn: () => T) => p.frame!.evaluate(fn);
const verdictOf = (p: Player) => inW(p, () => { const v = (window as any).lockcroak.store.lastVerdict(); return v ? { kind: v.kind, hand: v.hand } : null; });

async function sit(p: Player, pad: number) {
  const f = p.frame!;
  await f.locator('[data-go="join"]').click().catch(() => undefined);
  for (let i = 0; i < 4; i++) await f.locator(".modal-wrap [data-next]").click({ timeout: 1500 }).catch(() => undefined);
  await f.evaluate((n) => (window as any).lockcroak.proto.seat("sit", n), pad);
  await expect.poll(() => f.evaluate(() => (window as any).lockcroak.store.table.pads.includes((window as any).lockcroak.store.me)), { timeout: 60_000 }).toBe(true);
}

async function play(ps: Player[]) {
  const before = (await verdictOf(ps[0]!))?.hand ?? null;
  const t0 = Date.now();
  while (Date.now() - t0 < 240_000) {
    for (const p of ps) {
      const cc = p.frame!.locator('#act [data-a="cc"]');
      if (await cc.isVisible().catch(() => false)) await cc.click({ timeout: 3000 }).catch(() => undefined);
    }
    const v = await verdictOf(ps[0]!);
    if (v && v.hand !== before) return v;
    await ps[0]!.page.waitForTimeout(1000);
  }
  throw new Error("the hand did not end");
}

for (const encrypted of [false, true]) {
  test(`real Element (${encrypted ? "E2EE" : "plain"}): two frogs play to a green audit, a late joiner and a reload catch up`, async ({ browser }) => {
    test.skip(!ON, "set LC_ELEMENT=1 with LC_HS, LC_ELEMENT_URL and LC_ACCOUNTS to run against a real Element");
    test.setTimeout(600_000);
    const acc = accounts();
    const [a, b, c] = [acc.a!, acc.b!, acc.c!];
    const room = await makeRoom(a, [b, c], encrypted);
    await cs(b, `/join/${encodeURIComponent(room)}`, "POST", {});
    const A = await player(browser, a), B = await player(browser, b);
    for (const p of [A, B]) { await login(p); await openWidget(p, room); }
    await sit(A, 0);
    await sit(B, 3);
    await A.frame!.locator('#act [data-a="next"]').click({ timeout: 30_000 });
    const v = await play([A, B]);
    expect(v.kind).toBe("ok");
    await expect.poll(() => verdictOf(B), { timeout: 60_000 }).toEqual(v);
    await A.page.screenshot({ path: `${RESULTS}element-${encrypted ? "e2ee" : "plain"}-A-audit.png` });

    // reload mid-hand: B lands back at the table and the hand finishes
    await A.frame!.locator('#act [data-a="next"]').click({ timeout: 30_000 });
    await expect.poll(() => inW(A, () => (window as any).lockcroak.store.table.hand?.phase ?? null), { timeout: 60_000 }).toBe("bet");
    await B.page.reload();
    await openWidget(B, room);
    await expect(B.frame!.locator(".tablebox")).toBeVisible({ timeout: 60_000 });
    const v2 = await play([A, B]);
    expect(["ok", "void-timeout"]).toContain(v2.kind);

    // a late joiner sees the table from the digest
    await cs(c, `/join/${encodeURIComponent(room)}`, "POST", {});
    const C = await player(browser, c);
    await login(C);
    await openWidget(C, room);
    await expect.poll(() => verdictOf(C), { timeout: 120_000 }).toEqual(v2);
    await C.page.screenshot({ path: `${RESULTS}element-${encrypted ? "e2ee" : "plain"}-C-late.png` });

    for (const p of [A, B, C]) expect(p.errors).toEqual([]);
  });
}
