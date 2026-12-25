import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import {
  defaultAccount,
  newFakeApi,
  rememberLogin,
  serveAccountApi,
  type FakeApi,
} from './helpers/account-fake';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakeWorkshop, type FakeWorkshop } from './helpers/workshop-fake';

// Decision 216 (maintainer, 2026-12-10): an account subscription whose tank the workshop removed,
// and that this device does not hold, is deleted from the account by this device (the workshop's
// clear "no such tank"); no note is shown. A device that still holds the tank, offline meanwhile,
// still turns it into its own tank when it comes back: that needs no row. Two browser contexts are
// two devices of one account on one fake server.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(40);
const removed = CARDS.find((card) => card.usableAsEnemy && !card.usableByPlayer)!;
const PROFILE = 'soaptank.profile.v1';

const action = (page: Page, id: string) => page.locator(`.wk-action[data-action="${id}"]`);
const extraContexts: BrowserContext[] = [];
test.afterEach(async () => {
  for (const context of extraContexts.splice(0)) await context.close();
});

async function setUp(page: Page, api: FakeApi): Promise<FakeWorkshop> {
  await rememberLogin(page);
  await serveAccountApi(page, api);
  const workshop = await fakeWorkshop(page, CARDS, 6, api);
  workshop.existence = true;
  return workshop;
}

async function play(page: Page, address: string) {
  await page.goto(address);
  await passStartScreen(page);
}

/** A new device of the account (its own context, its own storage) that starts the game. */
async function newDevice(browser: Browser, api: FakeApi, gone: string[]) {
  const { baseURL, viewport, serviceWorkers } = test.info().project.use;
  const context = await browser.newContext({ baseURL, viewport, serviceWorkers });
  extraContexts.push(context);
  const page = await context.newPage();
  const workshop = await setUp(page, api);
  for (const id of gone) workshop.gone.add(id);
  await play(page, '/');
  await waitForMainMenu(page);
  return { page, workshop };
}

async function stored(page: Page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    const profile = raw ? JSON.parse(raw) : {};
    const find = (value: unknown, field: string): unknown => {
      if (!value || typeof value !== 'object') return undefined;
      const record = value as Record<string, unknown>;
      if (Array.isArray(record[field])) return record[field];
      for (const inner of Object.values(record)) {
        const found = find(inner, field);
        if (found) return found;
      }
      return undefined;
    };
    return {
      subscriptions: ((find(profile, 'subscriptions') ?? []) as { id: string }[]).map((s) => s.id),
      tanks: ((find(profile, 'tanks') ?? []) as { name: string }[]).map((tank) => tank.name),
    };
  }, PROFILE);
}

test('a device that never held a removed tank deletes its row from the account, says nothing, and the holder, offline meanwhile, still keeps the tank as its own', async ({
  browser,
  page,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = newFakeApi({ account: defaultAccount({ handle: 'ann' }) });
  const a = { page, workshop: await setUp(page, api) };

  // Device A (the holder) subscribes, and then goes quiet (offline).
  await play(page, `/workshop/tank/${removed.id}`);
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await action(page, 'subscribe').click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  await expect.poll(() => api.subscriptions.map((held) => held.id)).toEqual([removed.id]);
  await page.goto('about:blank');

  // A moderator removes the tank. Device B never held it: it reads the account's row, the workshop
  // says "no such tank", and B deletes the row. B has no tank, no subscription and no note.
  a.workshop.gone.add(removed.id);
  const b = await newDevice(browser, api, [removed.id]);
  await expect.poll(() => api.subscriptions).toEqual([]);
  expect(await stored(b.page)).toEqual({ subscriptions: [], tanks: [] });
  await expect(b.page.locator('.address-notice')).toHaveText('');
  expect(api.library).toEqual([]);

  // A comes back: it keeps the tank as its own, by its start-up check (which needs no row) or by its
  // pass finding the row gone (which of the two wins is a race, and it must not matter: decision
  // 209 says the player is told, whichever path converts), and the tank reaches B through the
  // account library.
  await play(a.page, '/');
  await waitForMainMenu(a.page);
  await expect.poll(async () => (await stored(a.page)).tanks).toEqual([removed.name]);
  // Told, with the note's words, on the device that made the tank. (That it is told only once is
  // pinned in the unit tests: a second delivery would replace the same words here.)
  const note = `${removed.name} was removed from the workshop. It stays in your library as your own tank.`;
  await expect(a.page.locator('.address-notice')).toContainText(note);
  await expect.poll(() => api.library.map((tank) => tank.name)).toEqual([removed.name]);
  await b.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(async () => (await stored(b.page)).tanks).toEqual([removed.name]);
  // B only brought the tank down from the account: it says nothing (told once per account).
  await expect(b.page.locator('.address-notice')).toHaveText('');
  await openMyTanks(b.page);
  await expect(b.page.locator('.wk-grid > li').filter({ hasText: removed.name })).toHaveCount(1);
  expect(api.subscriptions).toEqual([]);
  expect((await stored(a.page)).subscriptions).toEqual([]);
  expect(errors).toEqual([]);
});

test('a tank that still exists is never deleted by a device that does not hold it', async ({
  browser,
  page,
}) => {
  test.setTimeout(120000);
  const api = newFakeApi({ account: defaultAccount({ handle: 'ann' }) });
  await setUp(page, api);
  await play(page, `/workshop/tank/${removed.id}`);
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await action(page, 'subscribe').click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  await expect.poll(() => api.subscriptions.map((held) => held.id)).toEqual([removed.id]);
  const b = await newDevice(browser, api, []);
  await expect.poll(async () => (await stored(b.page)).subscriptions).toEqual([removed.id]);
  expect(api.subscriptions.map((held) => held.id)).toEqual([removed.id]);
});
