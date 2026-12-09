import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  defaultAccount,
  newFakeApi,
  rememberLogin,
  serveAccountApi,
  type FakeApi,
} from './helpers/account-fake';
import { fakeCards, fakePacks, fakeWorkshop } from './helpers/workshop-fake';

// Workstream G, decision 185: the held weekly pack follows the account, with the pack mark of each
// tank, and a pack tank that became a normal subscription stays one on the other device. Two
// browser contexts are two devices of one account on one fake server (`serveAccountApi`).
test.describe.configure({ mode: 'parallel' });

const WEEK = '2026-11-27';
const WEEKS = [WEEK, '2026-11-20', '2026-11-13', '2026-11-06'];
const PROFILE = 'soaptank.profile.v1';

/** The tab on a device that is open on the pack page. */
async function openPacks(page: Page) {
  await page.goto('/workshop/packs');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}

async function setUp(page: Page, api: FakeApi) {
  await rememberLogin(page);
  await serveAccountApi(page, api);
  await fakeWorkshop(page, fakeCards(80), 6, api);
  await fakePacks(page, WEEKS, 4);
}

/** A second device: its own context (its own storage), the same account server. */
async function device(browser: Browser, api: FakeApi) {
  const { baseURL, viewport, serviceWorkers } = test.info().project.use;
  const context = await browser.newContext({ baseURL, viewport, serviceWorkers });
  const page = await context.newPage();
  await setUp(page, api);
  await openPacks(page);
  return { page, context };
}

/** Subscriptions stored on the device, with the pack mark each carries. */
async function stored(page: Page) {
  return page.evaluate((key) => {
    const find = (value: unknown): unknown => {
      if (!value || typeof value !== 'object') return undefined;
      const record = value as Record<string, unknown>;
      if (Array.isArray(record.subscriptions)) return record.subscriptions;
      for (const inner of Object.values(record)) {
        const found = find(inner);
        if (found) return found;
      }
      return undefined;
    };
    const raw = localStorage.getItem(key);
    return ((raw && find(JSON.parse(raw))) || []) as { id: string; pack?: string }[];
  }, PROFILE);
}

/** The network came back: a pass of the sync now (the same event the game listens to). */
const wake = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('online')));

test('the held pack follows the account with its marks, and a tank kept on leaving stays a normal subscription on both devices', async ({
  browser,
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = newFakeApi({ account: defaultAccount({ handle: 'ann' }) });
  await setUp(page, api);
  await openPacks(page);
  await page.getByRole('button', { name: 'Subscribe to pack' }).click();
  await expect(page.getByTestId('pack-subscribed')).toBeVisible();
  const held = await stored(page);
  expect(held.length).toBeGreaterThan(1);

  // Device A: every tank goes up with the pack's date, and nothing else of the pack.
  await expect.poll(() => api.subscriptions.length).toBe(held.length);
  expect(api.subscriptions.every((row) => row.pack === WEEK)).toBe(true);

  // Device B, a new one: the same pack is held, with the same marks.
  const b = await device(browser, api);
  // The tanks come down one step at a time, so wait for all of them.
  await expect
    .poll(async () => (await stored(b.page)).map((tank) => tank.id).sort())
    .toEqual(held.map((tank) => tank.id).sort());
  await expect(b.page.getByTestId('pack-subscribed')).toBeVisible();
  const there = await stored(b.page);
  expect(there.every((tank) => tank.pack === WEEK)).toBe(true);

  // B leaves the pack and keeps one tank: the rest leave the account, the kept one loses its mark.
  const kept = there[0]!;
  await b.page.getByRole('button', { name: 'Leave pack' }).click();
  const dialog = b.page.getByRole('dialog', { name: 'Leave Week 48?' });
  await dialog.locator(`[data-tank-id="${kept.id}"]`).click();
  await dialog.getByRole('button', { name: 'Leave pack' }).click();
  await expect(b.page.getByTestId('install-note')).toContainText('left your library');
  await expect
    .poll(() => api.subscriptions.map((row) => [row.id, row.pack]))
    .toEqual([[kept.id, null]]);

  // A follows: only the kept tank is left, and it is a normal subscription (no mark), not put back.
  await wake(page);
  await expect.poll(async () => (await stored(page)).map((tank) => tank.id)).toEqual([kept.id]);
  expect((await stored(page))[0]!.pack).toBeUndefined();
  await expect(page.getByRole('button', { name: 'Subscribe to pack' })).toBeVisible();
  await wake(b.page);
  await page.waitForTimeout(1500);
  expect(api.subscriptions.map((row) => [row.id, row.pack])).toEqual([[kept.id, null]]);
  expect(errors).toEqual([]);
  await b.context.close();
});
