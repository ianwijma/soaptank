import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  defaultAccount,
  newFakeApi,
  rememberLogin,
  serveAccountApi,
  type FakeApi,
} from './helpers/account-fake';
import { builtInTanks } from './helpers/built-in-tanks';
import {
  leaveEditor,
  loadTankFromLibrary,
  openMyTanks,
  placePartAt,
  renameTank,
} from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureBuild } from './helpers/tank-code';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// Decisions 208, 209 and 210 (maintainer, 2026-12-10): a tank kept from a removed workshop tank
// says "by <maker>" as plain text, the player is told once, and Publish is withheld while the build
// is the one it was kept with. The mark and the author follow the account to a second device.
test.describe.configure({ mode: 'parallel' });

const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const CODE = encodeFixtureBuild(builtInTanks.avatar_defaults[0]);
const PROFILE = 'soaptank.profile.v1';
const NOTE = 'Gone tank was removed from the workshop. It stays in your library as your own tank.';
const REASON = 'This tank was kept from a removed workshop tank. Change its build to publish it.';

const sub = (id: string, name: string) => ({
  id,
  version: 1,
  code: CODE,
  name,
  handle: 'ann',
  latestVersion: 1,
  seenVersion: 1,
  uses: 1,
});

async function removedOnStart(page: Page) {
  await page.route(API_HOST, (route) => {
    const url = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname.startsWith('/tanks/'))
      return route.fulfill({ status: 404, headers: cors, body: '{}' });
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ exist: [] }) });
  });
  await page.addInitScript(
    (record) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      tanks: [],
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions: [sub('gone-1', 'Gone tank')],
    },
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}

const publish = (page: Page) => page.getByTestId('editor-publish');
/** Publish looks off and says why (as a refused Save does); it stays pressable so a press can say it. */
async function expectWithheld(page: Page) {
  await expect(publish(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(publish(page)).toHaveAttribute('title', REASON);
}
async function expectOffered(page: Page) {
  await expect(publish(page)).toBeEnabled();
  await expect(publish(page)).not.toHaveAttribute('aria-disabled', 'true');
  await expect(publish(page)).not.toHaveAttribute('title', REASON);
}
const card = (page: Page, name: string) =>
  page.locator('.saved-tanks article').filter({ has: page.getByText(name, { exact: true }) });

test('the card says "by <maker>" in plain text, and Publish waits for another build', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await removedOnStart(page);
  await expect(page.locator('.address-notice')).toContainText(NOTE);

  // The card (decision 208): the maker, not "you", and no link to a page.
  await openMyTanks(page);
  const gone = card(page, 'Gone tank');
  await expect(gone.locator('.wk-card-publisher')).toHaveText('ann');
  await expect(gone.locator('button.wk-card-publisher')).toHaveCount(0);
  await expect(gone).not.toContainText('you');

  // Publish is withheld as it is (decision 210), with the reason; it can be played and edited.
  await loadTankFromLibrary(page, 'Gone tank');
  await expectWithheld(page);
  // A press says why, in the editor's notice, and opens nothing.
  // (`force`: Playwright counts aria-disabled as not enabled, but the button takes the press.)
  await publish(page).click({ force: true });
  await expect(page.locator('.editor-notice')).toContainText(REASON);
  await expect(page.getByTestId('publish-card')).toHaveCount(0);
  // A rename is no change of the build.
  await renameTank(page, 'Renamed kept tank');
  await expectWithheld(page);
  // Another build is a new tank: Publish is offered.
  await placePartAt(page, 'Small Bubble', 90, 90);
  await expectOffered(page);

  // Saved, it is an own tank with the mark still on it, and the author is still the maker.
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  await expectOffered(page);
  await leaveEditor(page);
  const profile = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), PROFILE);
  const saved = profile.tanks.find((tank: { name: string }) => tank.name === 'Renamed kept tank');
  expect(saved.author).toBe('ann');
  expect(saved.keptFrom.maker).toBe('ann');
  // The tank the editor opened on is still there, with its mark, as it was kept.
  const original = profile.tanks.find((tank: { name: string }) => tank.name === 'Gone tank');
  expect(original.keptFrom).toEqual(saved.keptFrom);
  expect(errors).toEqual([]);
});

test('a roles-only change does not offer Publish', async ({ page }) => {
  await removedOnStart(page);
  await openMyTanks(page);
  await loadTankFromLibrary(page, 'Gone tank');
  await expectWithheld(page);
  // The kept tank is for the player alone: adding the enemy role is a change of the roles only.
  const asEnemy = page.getByTestId('editor-roles').getByRole('checkbox', { name: 'as an enemy' });
  await expect(asEnemy).not.toBeChecked();
  await asEnemy.check();
  await expect(asEnemy).toBeChecked();
  await expectWithheld(page);
});

// More cards than there are built-in player tanks (39), so some card is an enemy with a publisher.
const CARDS = fakeCards(44);
const removed = CARDS.find(
  (candidate) => candidate.usableAsEnemy && !candidate.usableByPlayer && candidate.publisher.handle,
)!;
const maker = removed.publisher.handle!;
const action = (page: Page, id: string) => page.locator(`.wk-action[data-action="${id}"]`);

async function device(page: Page, api: FakeApi) {
  await rememberLogin(page);
  await serveAccountApi(page, api);
  const workshop = await fakeWorkshop(page, CARDS, 6, api);
  workshop.existence = true;
  return workshop;
}

async function secondDevice(browser: Browser, api: FakeApi) {
  const { baseURL, viewport, serviceWorkers } = test.info().project.use;
  const context = await browser.newContext({ baseURL, viewport, serviceWorkers });
  const page = await context.newPage();
  await device(page, api);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  return { page, context };
}

test('the mark and the author reach the second device of the account', async ({
  browser,
  page,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = newFakeApi({ account: defaultAccount({ handle: 'ann' }) });
  const workshop = await device(page, api);

  // Device A subscribes, the tank is removed, and A's start-up keeps it as its own tank.
  await page.goto(`/workshop/tank/${removed.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await action(page, 'subscribe').click();
  await expect(action(page, 'subscribe')).toContainText('Subscribed');
  await expect.poll(() => api.subscriptions.map((held) => held.id)).toEqual([removed.id]);
  workshop.gone.add(removed.id);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(page.locator('.address-notice')).toContainText(
    `${removed.name} was removed from the workshop. It stays in your library as your own tank.`,
  );
  // The account holds the tank with its maker and the build it was kept with.
  await expect.poll(() => api.library.map((tank) => tank.name)).toEqual([removed.name]);
  expect(api.library[0]!.kept).toEqual({ maker, build: expect.stringMatching(/^[0-9a-f]{32}$/) });

  // Device B, new, gets the tank from the account: the maker is its author and Publish is withheld.
  const b = await secondDevice(browser, api);
  try {
    // UNCONFIRMED: the device that only pulls the tank is not told (the note is the converting
    // device's, once per account).
    await expect(b.page.locator('.address-notice')).toHaveText('');
    await openMyTanks(b.page);
    const shown = card(b.page, removed.name);
    await expect(shown).toHaveCount(1, { timeout: 30000 });
    await expect(shown.locator('.wk-card-publisher')).toHaveText(maker);
    await expect(shown.locator('button.wk-card-publisher')).toHaveCount(0);
    await loadTankFromLibrary(b.page, removed.name);
    await expectWithheld(b.page);
    // A change of the build offers Publish there too.
    await placePartAt(b.page, 'Small Bubble', 90, 90);
    await expectOffered(b.page);
  } finally {
    await b.context.close();
  }
  expect(errors).toEqual([]);
});
