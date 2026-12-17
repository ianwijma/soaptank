import { expect, test, type Page, type Route } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { fakeAccountApi, defaultAccount, rememberLogin } from './helpers/account-fake';
import { builtInTanks } from './helpers/built-in-tanks';
import { encodeFixtureBuild } from './helpers/tank-code';
import { waitForMainMenu } from './helpers/main-menu';
import { openEditor, placePart, saveTank } from './helpers/journey/editor';

// Workstream G, G18: the guest import at account creation (decision 14) and the account library
// (decision 81). A fake API stands in for the server and a fake login for Discord.
test.describe.configure({ mode: 'parallel' });

const starter: TankDesign = builtInTanks.avatar_defaults[0];
const own = (id: string, name: string): TankDesign => {
  // Each tank has its own build: the same build under another name is one tank (decision 179).
  const shift = Number(id.slice(-1));
  const tank: TankDesign = {
    ...starter,
    id,
    name,
    avatar: false,
    parts: starter.parts.map((part, index) =>
      index === 0 ? { ...part, x: part.x + shift } : part,
    ),
  };
  delete tank.sourceCode;
  return tank;
};
const profile = (tanks: TankDesign[], name: string) => ({
  version: 1,
  name,
  creatorHelpSeen: true,
  tanks,
  achievements: [],
  progression: [],
  nextTankId: 10000100,
  settings: {},
});

/**
 * The one profile of a guest who played a while, with tanks of its own (Alpha and Beta, and Gamma
 * with `gamma`). `extra` is a second profile in slot 2 (a device from before decision 170): the
 * first Play deletes it.
 */
async function seedSlots(
  page: Page,
  { gamma = false, extra }: { gamma?: boolean; extra?: { name: string; tanks: TankDesign[] } } = {},
) {
  await page.addInitScript(
    ([one, two]) => {
      // Once per tab: a reload keeps what the game wrote since (its profile id, its sync links).
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('soaptank.profile.v1', one!);
      if (two) localStorage.setItem('soaptank.profile.v1.2', two);
      localStorage.setItem('soaptank.profile.v1.selected', '1');
    },
    [
      JSON.stringify({
        ...profile(
          [
            own('L10000001', 'Alpha'),
            own('L10000002', 'Beta'),
            ...(gamma ? [own('L10000003', 'Gamma')] : []),
          ],
          'One',
        ),
        id: 'p1',
      }),
      extra ? JSON.stringify({ ...profile(extra.tanks, extra.name), id: 'p2' }) : '',
    ],
  );
}

async function toMenu(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}
/** The cards of this device's own tanks and subscriptions. */
const ownCards = (page: Page) => page.locator('.wk-grid > li');
/** The line that says how the sync with the account is doing. */
const syncLine = (page: Page) => page.getByTestId('library-sync');
/** The network came back: a pass of the sync now (the same event the game listens to). */
const wake = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('online')));
const importDialog = (page: Page) => page.getByRole('dialog', { name: /Bring your tanks along/ });

/** The fake login: back from Discord with the account just made. */
async function loginFresh(
  page: Page,
  accountAge: number,
  extra?: { name: string; tanks: TankDesign[] },
) {
  await seedSlots(page, { gamma: true, extra });
  const api = await fakeAccountApi(page, {
    account: null,
    discordName: 'Ada Lovelace',
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  // The fake start address makes the account (just made, or `accountAge` ms old) and sends back.
  api.account = defaultAccount({ createdAt: Date.now() - accountAge });
  await page.locator('.account-pill').click();
  await page
    .getByRole('dialog', { name: 'Account' })
    .getByRole('button', { name: 'Log in with Discord' })
    .click();
  return api;
}

test('a device that held two profiles offers the tanks of the one that is left (decision 170)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Slot 2 (not the selected one) is deleted by the first Play, and its tank is not offered.
  await loginFresh(page, 1000, { name: 'Two', tanks: [own('L10000004', 'Delta')] });
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(importDialog(page)).toBeVisible();
  await expect(importDialog(page)).toContainText('3 tanks on this device');
  await expect(importDialog(page)).not.toContainText('profiles');
  await expect(importDialog(page).getByRole('textbox')).toHaveCount(3);
  expect(await page.evaluate(() => localStorage.getItem('soaptank.profile.v1.2'))).toBeNull();
  expect(errors).toEqual([]);
});

test('a new account is offered the tanks of the profile, named after the Discord name', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = await loginFresh(page, 1000);
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(importDialog(page)).toBeVisible();
  await expect(importDialog(page)).toContainText('3 tanks on this device');
  const names = importDialog(page).getByRole('textbox');
  await expect(names).toHaveCount(3);
  await expect(names.nth(0)).toHaveValue('Ada Lovelace tank 1');
  await expect(names.nth(2)).toHaveValue('Ada Lovelace tank 3');
  // Nothing has been sent before the player says so.
  expect(api.requests).not.toContain('POST /me/library');

  await names.nth(1).fill('Beta, renamed');
  await importDialog(page).getByRole('button', { name: 'Copy 3 tanks' }).click();
  await expect(page.getByTestId('import-result')).toContainText(
    '3 tanks are in your account library',
  );
  const sent = (api.bodies['POST /me/library'] ?? []) as { name: string; code: string }[];
  expect(sent.map((tank) => tank.name)).toEqual([
    'Ada Lovelace tank 1',
    'Beta, renamed',
    'Ada Lovelace tank 3',
  ]);
  expect(sent.every((tank) => tank.code.startsWith('ST2.'))).toBe(true);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(importDialog(page)).toHaveCount(0);

  // The tanks of this device stay where they are; the sync links them to the copies it finds (the
  // same tank under a placeholder name is one tank, not two) and the account's third comes down.
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(syncLine(page)).toHaveAttribute('data-sync', 'done');
  await expect(ownCards(page)).toHaveCount(3);
  expect(api.library).toHaveLength(3);
  expect(api.requests.filter((r) => r === 'POST /me/library')).toHaveLength(3);
  expect(errors).toEqual([]);
});

test('"Not now" sends nothing, and the offer does not come back on a reload', async ({ page }) => {
  const api = await loginFresh(page, 1000);
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await importDialog(page).getByRole('button', { name: 'Not now' }).click();
  await expect(importDialog(page)).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(page.locator('.account-pill')).toHaveText('Logged in');
  await expect(importDialog(page)).toHaveCount(0);
  // The sync ran (it asked for the list) but sent none of the tanks the player held back.
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(syncLine(page)).toHaveAttribute('data-sync', 'done');
  expect(api.requests).toContain('GET /me/library');
  expect(api.requests).not.toContain('POST /me/library');
  // The device's own tanks stay as they were (Alpha, Beta and Gamma).
  await expect(ownCards(page)).toHaveCount(3);
});

test('a login into an older account offers nothing', async ({ page }) => {
  await loginFresh(page, 3 * 24 * 3600 * 1000);
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(page.locator('.account-pill')).toHaveText('Logged in');
  await expect(importDialog(page)).toHaveCount(0);
});

test('a refused tank is listed with the reason and the rest still go', async ({ page }) => {
  const api = await loginFresh(page, 1000);
  const refuse = async (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const sent = JSON.parse(route.request().postData() ?? '{}') as { name: string };
    if (sent.name !== 'Ada Lovelace tank 2') return route.fallback();
    return route.fulfill({
      status: 400,
      headers: {
        'access-control-allow-origin': route.request().headers()['origin'] ?? '',
        'access-control-allow-credentials': 'true',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ error: 'bad_name', message: 'That name is not allowed.' }),
    });
  };
  await page.route(/\/me\/library$/, refuse);
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await importDialog(page).getByRole('button', { name: 'Copy 3 tanks' }).click();
  await expect(page.getByTestId('import-result')).toContainText('2 of 3 tanks');
  await expect(page.locator('.import-failed')).toContainText('Ada Lovelace tank 2');
  // The answer is read: the focus moved to it from the form that went away.
  await expect(page.getByTestId('import-result')).toBeFocused();
  // Trying again sends only the tank that did not go.
  await page.unroute(/\/me\/library$/, refuse);
  await page.getByRole('button', { name: 'Try the tank again' }).click();
  await expect(page.getByTestId('import-result')).toContainText('3 tanks are in your account');
  expect(api.library).toHaveLength(3);
});

test('a game that never logged in has no account library and calls nothing', async ({ page }) => {
  await seedSlots(page);
  const api = await fakeAccountApi(page);
  await toMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await expect(page.getByText('ACCOUNT', { exact: true })).toHaveCount(0);
  expect(api.requests).toEqual([]);
});

test('the library syncs by itself: the account comes down, the device goes up, deletes follow', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seedSlots(page);
  // Other tanks than the device's (the seeded ones all have the starter's parts): a tank of the
  // same parts under another name would be taken for the same tank.
  const other = (n: number, name: string) =>
    encodeFixtureBuild({ ...builtInTanks.avatar_defaults[n], id: 'x', name });
  const code = other(1, 'Pops');
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann', createdAt: Date.now() - 5 * 24 * 3600 * 1000 }),
    library: [
      { id: 'lib_a', name: 'Pops', code, createdAt: 2 },
      { id: 'lib_b', name: 'Gone soon', code: other(2, 'Gone soon'), createdAt: 1 },
    ],
  });
  await rememberLogin(page);
  await toMenu(page);
  await expect(importDialog(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  // Decision 168: the two libraries meet by themselves. The account's tanks come down, the
  // device's go up, and there is no second list and no button to press.
  await expect(syncLine(page)).toHaveAttribute('data-sync', 'done');
  await expect(ownCards(page)).toHaveCount(4);
  for (const name of ['Alpha', 'Beta', 'Pops', 'Gone soon'])
    await expect(ownCards(page).filter({ hasText: name })).toHaveCount(1);
  expect(api.library.map((tank) => tank.name).sort()).toEqual([
    'Alpha',
    'Beta',
    'Gone soon',
    'Pops',
  ]);
  await expect(page.getByRole('button', { name: 'Save my tanks to the account' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /to this device$/ })).toHaveCount(0);

  // A delete here is a delete in the account, a moment later.
  const card = (name: string) => ownCards(page).filter({ hasText: name });
  await card('Gone soon')
    .getByRole('button', { name: /^Delete/ })
    .click();
  await card('Gone soon')
    .getByRole('button', { name: /^Confirm delete/ })
    .click();
  await expect(card('Gone soon')).toHaveCount(0);
  await expect.poll(() => api.library.map((tank) => tank.name).includes('Gone soon')).toBe(false);

  // A tank added in the account on another device comes down, and one deleted there goes.
  api.library.unshift({ id: 'lib_other', name: 'From a phone', code, createdAt: Date.now() });
  api.library = api.library.filter((tank) => tank.name !== 'Pops');
  await wake(page);
  await expect(card('From a phone')).toHaveCount(1);
  await expect(card('Pops')).toHaveCount(0);
  await expect(ownCards(page)).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('a tank saved in the editor goes to the account', async ({ page }) => {
  await seedSlots(page);
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await toMenu(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  await saveTank(page, 'Synced Minnow');
  await expect.poll(() => api.library.map((tank) => tank.name)).toContain('Synced Minnow');
  const sent = (api.bodies['POST /me/library'] ?? []) as { name: string; code: string }[];
  expect(sent.find((tank) => tank.name === 'Synced Minnow')?.code).toMatch(/^ST2\./);
});

test('an account that cannot be reached says so, the tanks are untouched, and what changed meanwhile goes up later', async ({
  page,
}) => {
  await seedSlots(page);
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await toMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(syncLine(page)).toHaveAttribute('data-sync', 'done');
  expect(api.library).toHaveLength(2);
  // The workshop goes away: the game says so and plays on.
  api.down = true;
  await wake(page);
  await expect(syncLine(page)).toHaveAttribute('data-sync', 'offline');
  await expect(syncLine(page)).toContainText('cannot be reached');
  await expect(ownCards(page).filter({ hasText: 'Alpha' })).toHaveCount(1);
  await expect(ownCards(page)).toHaveCount(2);
  // A delete made while the account is out of reach is sent when it is back.
  await ownCards(page)
    .filter({ hasText: 'Beta' })
    .getByRole('button', { name: /^Delete/ })
    .click();
  await ownCards(page)
    .filter({ hasText: 'Beta' })
    .getByRole('button', { name: /^Confirm delete/ })
    .click();
  api.down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(syncLine(page)).toHaveAttribute('data-sync', 'done');
  expect(api.library.map((tank) => tank.name)).toEqual(['Alpha']);
  await expect(ownCards(page)).toHaveCount(1);
});
