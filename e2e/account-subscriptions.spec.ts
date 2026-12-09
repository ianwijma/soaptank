import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  defaultAccount,
  fakeAccountApi,
  newFakeApi,
  rememberLogin,
  serveAccountApi,
  type FakeApi,
} from './helpers/account-fake';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// Workstream G, decision 185: subscriptions follow the account, at the moments the own tanks do
// (decision 168). Two browser contexts are two devices of one account: one fake server for both
// (`serveAccountApi`), each with its own storage. A logged-out device makes no call.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(40);
const [first, second] = CARDS.filter((card) => card.usableByPlayer && card.version > 1);
const PROFILE = 'soaptank.profile.v1';

const action = (page: Page, id: string) => page.locator(`.wk-action[data-action="${id}"]`);
const titles = (page: Page) => page.locator('.saved-tanks .wk-card-title');
/** The network came back: a pass of the sync now (the same event the game listens to). */
const wake = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('online')));

/** A second device: its own context (its own storage), the same account server. */
async function device(browser: Browser, api: FakeApi, address: string) {
  const { baseURL, viewport, serviceWorkers } = test.info().project.use;
  const context = await browser.newContext({ baseURL, viewport, serviceWorkers });
  const page = await context.newPage();
  await rememberLogin(page);
  await serveAccountApi(page, api);
  await fakeWorkshop(page, CARDS, 6, api);
  await page.goto(address);
  await page.getByRole('button', { name: 'Play' }).click();
  return { page, context };
}

/** Subscriptions stored on the device, by id, with the version and the code held. */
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
    return ((raw && find(JSON.parse(raw))) || []) as {
      id: string;
      version: number;
      code: string;
      pack?: string;
    }[];
  }, PROFILE);
}

test('a subscription made on one device appears on the other at login, and unsubscribing there takes it from here', async ({
  browser,
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = newFakeApi({ account: defaultAccount({ handle: 'ann' }) });
  await serveAccountApi(page, api);
  await rememberLogin(page);
  // A subscription that left the account is unsubscribed here only on a clear "the tank exists"
  // from the workshop (decision 216: no answer changes nothing), so the workshop answers `/exists`.
  const workshopA = await fakeWorkshop(page, CARDS, 6, api);
  workshopA.existence = true;
  await page.goto(`/workshop/tank/${first.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await action(page, 'subscribe').click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  // Device A: the subscription goes up by itself, as a reference (no code).
  await expect.poll(() => api.subscriptions.map((held) => held.id)).toEqual([first.id]);
  expect(api.subscriptions[0]).toMatchObject({
    id: first.id,
    version: first.version,
    pack: null,
  });
  expect(JSON.stringify(api.bodies[`PUT /me/subscriptions/${first.id}`])).not.toContain('code');

  // Device B, a new one: the account's subscription is there at once, to look at and to fight.
  const b = await device(browser, api, '/');
  await waitForMainMenu(b.page);
  await openMyTanks(b.page);
  await expect(titles(b.page)).toHaveText([first.name]);
  const held = await stored(b.page);
  expect(held).toHaveLength(1);
  expect(held[0]).toMatchObject({ id: first.id, version: first.version });
  expect(held[0]!.code).toMatch(/^ST2\./);

  // Unsubscribe on B (from the tank's page); the account loses it and A follows.
  await b.page.goto(`/workshop/tank/${first.id}`);
  await b.page.getByRole('button', { name: 'Play' }).click();
  await expect(action(b.page, 'subscribe')).toContainText('Subscribed');
  await action(b.page, 'subscribe').click();
  await b.page
    .getByRole('dialog', { name: 'Remove from your library?' })
    .getByRole('button', { name: 'Unsubscribe' })
    .click();
  await expect.poll(() => api.subscriptions).toEqual([]);
  await wake(page);
  await expect(action(page, 'subscribe')).not.toContainText('Subscribed');
  expect(await stored(page)).toEqual([]);

  // And a second tank subscribed on B reaches A.
  await action(b.page, 'subscribe').click();
  await expect.poll(() => api.subscriptions.map((s) => s.id)).toEqual([first.id]);
  await wake(page);
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  expect(errors).toEqual([]);
  await b.context.close();
});

test('logging in on a device that holds subscriptions merges them with the account’s', async ({
  page,
}) => {
  // The account already holds `second` (made on another device); this device holds `first`.
  const api = newFakeApi({
    account: defaultAccount({ handle: 'ann' }),
    subscriptions: [
      {
        id: second.id,
        version: second.version,
        seenVersion: second.version,
        pack: null,
        changedAt: Date.now() - 5000,
      },
    ],
  });
  await serveAccountApi(page, api);
  await fakeWorkshop(page, CARDS, 6, api);
  // Logged out first: the player subscribes with no account to call.
  await page.goto(`/workshop/tank/${first.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await action(page, 'subscribe').click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  expect(api.requests.filter((request) => request.includes('/me/subscriptions'))).toEqual([]);

  // Now the login is known (the same reload a login return makes): both lists meet.
  await rememberLogin(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect
    .poll(() => api.subscriptions.map((held) => held.id).sort())
    .toEqual([first.id, second.id].sort());
  await openMyTanks(page);
  await expect(titles(page)).toHaveCount(2);
  expect((await stored(page)).map((held) => held.id).sort()).toEqual([first.id, second.id].sort());
});

test('a device that is not logged in makes no call to the account about subscriptions', async ({
  page,
}) => {
  const api = await fakeAccountApi(page);
  const fake = await fakeWorkshop(page, CARDS, 6, api);
  await page.goto(`/workshop/tank/${first.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await action(page, 'subscribe').click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  // Past the delay of the sync, and a nudge: still nothing.
  await page.waitForTimeout(2500);
  await wake(page);
  await page.waitForTimeout(500);
  expect(api.requests.filter((request) => request.includes('/me/subscriptions'))).toEqual([]);
  expect(fake.calls.filter((call) => call.includes('/me/subscriptions'))).toEqual([]);
  expect((await stored(page)).map((held) => held.id)).toEqual([first.id]);
});

test('an account that cannot be reached leaves the subscriptions on the device, and they go up later', async ({
  page,
}) => {
  const api = newFakeApi({ account: defaultAccount({ handle: 'ann' }) });
  await serveAccountApi(page, api);
  await rememberLogin(page);
  await fakeWorkshop(page, CARDS, 6, api);
  await page.goto(`/workshop/tank/${first.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  // The login is known; then the account goes away (the network, a restart).
  await expect.poll(() => api.requests).toContain('GET /me/subscriptions');
  api.down = true;
  await action(page, 'subscribe').click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  await page.waitForTimeout(2000);
  expect(api.subscriptions).toEqual([]);
  expect((await stored(page)).map((held) => held.id)).toEqual([first.id]);
  api.down = false;
  await wake(page);
  await expect.poll(() => api.subscriptions.map((held) => held.id)).toEqual([first.id]);
});
