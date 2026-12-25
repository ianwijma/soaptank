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
import { withWorld } from './helpers/wide-window';

// Decision 199 (maintainer, 2026-12-09): a tank the workshop removed stays in the library as the
// player's own, and follows the account like any own tank. Two browser contexts are two devices of
// one account on one fake server (`serveAccountApi`); both subscribe, a moderator removes the tank,
// and each ends with one own tank, once, that still fights in the arena. A delete on one device
// removes it on the other.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(40);
// A tank for the enemy role alone: after the removal it is a tank of the player's own that fights.
const removed = CARDS.find((card) => card.usableAsEnemy && !card.usableByPlayer)!;
const PROFILE = 'soaptank.profile.v1';

const action = (page: Page, id: string) => page.locator(`.wk-action[data-action="${id}"]`);
const ownCards = (page: Page) => page.locator('.wk-grid > li');
/** The network came back: a pass of the sync now (the same event the game listens to). */
const wake = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('online')));

const extraContexts: BrowserContext[] = [];
test.afterEach(async () => {
  for (const context of extraContexts.splice(0)) await context.close();
});

interface Device {
  page: Page;
  workshop: FakeWorkshop;
}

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

/** A second device: its own context (its own storage), the same account server. */
async function secondDevice(browser: Browser, api: FakeApi, errors: string[]): Promise<Device> {
  const { baseURL, viewport, serviceWorkers } = test.info().project.use;
  const context = await browser.newContext({ baseURL, viewport, serviceWorkers });
  extraContexts.push(context);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const workshop = await setUp(page, api);
  await play(page, '/');
  await waitForMainMenu(page);
  return { page, workshop };
}

/** Both devices run a pass now, and the test waits until the account has been read for each. */
async function passOn(api: FakeApi, first: Page, second: Page) {
  const reads = () => api.requests.filter((request) => request === 'GET /me/library').length;
  const before = reads();
  await wake(first);
  await wake(second);
  await expect.poll(reads).toBeGreaterThanOrEqual(before + 2);
  // The subscriptions are read right after the tanks, in the same pass.
  await expect
    .poll(() => api.requests.filter((request) => request === 'GET /me/subscriptions').length)
    .toBeGreaterThanOrEqual(2);
}

/** What the device stores: the subscriptions' ids and the own tanks' names, with their codes. */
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
      tanks: ((find(profile, 'tanks') ?? []) as { name: string; sourceCode?: string }[]).map(
        (tank) => ({ name: tank.name, code: tank.sourceCode }),
      ),
    };
  }, PROFILE);
}

/** The removed tank is an enemy the arena can spawn from the player's own tanks. */
async function spawnsInArena(page: Page, name: string) {
  await page.getByRole('button', { name: 'Test arena', exact: true }).click();
  const arena = page.getByRole('region', { name: 'Test arena' });
  await expect(arena).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  const select = arena.getByRole('combobox', { name: 'Enemy' });
  await expect(select.locator('optgroup[label="My tanks"] option')).toHaveText([name]);
  await select.selectOption({ label: name });
  await arena.getByRole('button', { name: 'Spawn enemy' }).click();
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { name: string } }) => tank.design.name),
      ),
    )
    .toEqual([name]);
  await page.goBack();
  await waitForMainMenu(page);
}

test('a removed tank is one own tank on both devices, still fights in the arena, and a delete on one removes it on the other', async ({
  browser,
  page,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = newFakeApi({ account: defaultAccount({ handle: 'ann' }) });
  const a = { page, workshop: await setUp(page, api) };

  // Device A subscribes; device B, a new one, gets the subscription from the account.
  await play(page, `/workshop/tank/${removed.id}`);
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await action(page, 'subscribe').click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  await expect.poll(() => api.subscriptions.map((held) => held.id)).toEqual([removed.id]);
  const b = await secondDevice(browser, api, errors);
  await expect.poll(async () => (await stored(b.page)).subscriptions).toEqual([removed.id]);
  expect(api.library).toEqual([]);

  // A moderator removes the tank. Each device finds out when the game starts.
  a.workshop.gone.add(removed.id);
  b.workshop.gone.add(removed.id);
  await play(a.page, '/');
  await waitForMainMenu(a.page);
  await expect.poll(async () => (await stored(a.page)).subscriptions).toEqual([]);
  expect((await stored(a.page)).tanks.map((tank) => tank.name)).toEqual([removed.name]);
  // The row leaves the account's subscriptions and the tank joins its library, once.
  await expect.poll(() => api.subscriptions).toEqual([]);
  await expect.poll(() => api.library.map((tank) => tank.name)).toEqual([removed.name]);

  await play(b.page, '/');
  await waitForMainMenu(b.page);
  await expect.poll(async () => (await stored(b.page)).subscriptions).toEqual([]);
  await passOn(api, a.page, b.page);
  expect((await stored(b.page)).tanks.map((tank) => tank.name)).toEqual([removed.name]);
  expect((await stored(a.page)).tanks.map((tank) => tank.name)).toEqual([removed.name]);
  expect(api.library.map((tank) => tank.name)).toEqual([removed.name]);
  expect(api.subscriptions).toEqual([]);

  // On both devices it is an ordinary own tank in My tanks, and it fights in the arena.
  await openMyTanks(b.page);
  await expect(ownCards(b.page).filter({ hasText: removed.name })).toHaveCount(1);
  await b.page.goBack();
  await waitForMainMenu(b.page);
  await spawnsInArena(b.page, removed.name);
  await spawnsInArena(a.page, removed.name);

  // Delete on A: the account loses it and B follows.
  await openMyTanks(a.page);
  const card = ownCards(a.page).filter({ hasText: removed.name });
  await card.getByRole('button', { name: /^Delete/ }).click();
  await card.getByRole('button', { name: /^Confirm delete/ }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => api.library).toEqual([]);
  await wake(b.page);
  await expect.poll(async () => (await stored(b.page)).tanks).toEqual([]);
  // And nothing brings it back: not a pass, not another start.
  await passOn(api, a.page, b.page);
  expect(api.library).toEqual([]);
  expect(api.subscriptions).toEqual([]);
  expect((await stored(a.page)).tanks).toEqual([]);
  expect(errors).toEqual([]);
});
