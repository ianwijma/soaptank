import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { fakeAccountApi, defaultAccount, rememberLogin } from './helpers/account-fake';
import { builtInTanks } from './helpers/built-in-tanks';
import { encodeFixtureBuild } from './helpers/tank-code';
import { waitForMainMenu } from './helpers/main-menu';

// Workstream G, G18: the guest import at account creation (decision 14) and the account library
// (decision 81). A fake API stands in for the server and a fake login for Discord.
test.describe.configure({ mode: 'parallel' });

const starter: TankDesign = builtInTanks.avatar_defaults[0];
const own = (id: string, name: string): TankDesign => {
  const tank: TankDesign = { ...starter, id, name, avatar: false };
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

/** Two profile slots with tanks of their own, as a guest who played a while has them. */
async function seedSlots(page: Page) {
  await page.addInitScript(
    ([one, two]) => {
      localStorage.setItem('soaptank.profile.v1', one!);
      localStorage.setItem('soaptank.profile.v1.2', two!);
      localStorage.setItem('soaptank.profile.v1.selected', '1');
    },
    [
      JSON.stringify({
        ...profile([own('L10000001', 'Alpha'), own('L10000002', 'Beta')], 'One'),
        id: 'p1',
      }),
      JSON.stringify({ ...profile([own('L10000003', 'Gamma')], 'Two'), id: 'p2' }),
    ],
  );
}

async function toMenu(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}
const importDialog = (page: Page) => page.getByRole('dialog', { name: /Bring your tanks along/ });

/** The fake login: back from Discord with the account just made. */
async function loginFresh(page: Page, accountAge: number) {
  await seedSlots(page);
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

test('a new account is offered the tanks of all profiles, named after the Discord name', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = await loginFresh(page, 1000);
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(importDialog(page)).toBeVisible();
  await expect(importDialog(page)).toContainText('3 tanks on this device, in 2 profiles');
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

  // The tanks of this device stay where they are, and the account library shows the copies.
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.locator('.saved-tanks article').filter({ hasText: 'Alpha' })).toHaveCount(1);
  await expect(page.locator('[data-account-tank]')).toHaveCount(3);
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
  expect(api.requests).not.toContain('POST /me/library');
});

test('a login into an older account offers nothing', async ({ page }) => {
  await loginFresh(page, 3 * 24 * 3600 * 1000);
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(page.locator('.account-pill')).toHaveText('Logged in');
  await expect(importDialog(page)).toHaveCount(0);
});

test('a refused tank is listed with the reason and the rest still go', async ({ page }) => {
  await loginFresh(page, 1000);
  await page.route(/\/me\/library$/, async (route) => {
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
  });
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await importDialog(page).getByRole('button', { name: 'Copy 3 tanks' }).click();
  await expect(page.getByTestId('import-result')).toContainText('2 of 3 tanks');
  await expect(page.locator('.import-failed')).toContainText('Ada Lovelace tank 2');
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

test('the account library: copy a tank to this device, remove one, save own tanks to it', async ({
  page,
}) => {
  await seedSlots(page);
  const code = encodeFixtureBuild(own('x', 'Pops'));
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann', createdAt: Date.now() - 5 * 24 * 3600 * 1000 }),
    library: [
      { id: 'lib_a', name: 'Pops', code, createdAt: 2 },
      { id: 'lib_b', name: 'Gone soon', code, createdAt: 1 },
    ],
  });
  await rememberLogin(page);
  await toMenu(page);
  await expect(importDialog(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  const entry = (name: string) => page.locator('[data-account-tank]').filter({ hasText: name });
  await expect(entry('Pops')).toBeVisible();
  await expect(entry('Gone soon')).toBeVisible();

  // Copy to this device: an own tank, with the account keeping its own.
  await entry('Pops').getByRole('button', { name: 'Copy to this device' }).click();
  await expect(page.getByRole('status')).toContainText('Pops is now one of your own tanks');
  await expect(
    page.locator('.saved-tanks article:not([data-account-tank])').filter({ hasText: 'Pops' }),
  ).toHaveCount(1);
  await expect(entry('Pops')).toBeVisible();

  // Remove asks again before it acts.
  await entry('Gone soon').getByRole('button', { name: 'Remove' }).click();
  expect(api.requests).not.toContain('DELETE /me/library/lib_b');
  await entry('Gone soon').getByRole('button', { name: 'Confirm remove' }).click();
  await expect(entry('Gone soon')).toHaveCount(0);
  expect(api.requests).toContain('DELETE /me/library/lib_b');

  // Own tanks go to the account only when asked, with names the player can change.
  await page.getByRole('button', { name: 'Save my tanks to the account' }).click();
  await expect(importDialog(page)).toHaveCount(0);
  const saving = page.getByRole('dialog', { name: 'Save your tanks to the account?' });
  await expect(saving).toBeVisible();
  await expect(saving.getByRole('textbox').first()).toHaveValue('ann tank 1');
  await saving.getByRole('button', { name: /^Copy \d+ tanks?$/ }).click();
  await expect(page.getByTestId('import-result')).toContainText('in your account library now');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('[data-account-tank]').first()).toBeVisible();
  expect(api.library.length).toBeGreaterThan(2);
});

test('an account library that cannot be reached says so and the own tanks are untouched', async ({
  page,
}) => {
  await seedSlots(page);
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await toMenu(page);
  api.down = true;
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.locator('.account-library-note')).toContainText('cannot be reached');
  await expect(page.locator('.saved-tanks article').filter({ hasText: 'Alpha' })).toHaveCount(1);
});
