import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { fakeAccountApi, defaultAccount, rememberLogin } from './helpers/account-fake';
import { builtInTanks } from './helpers/built-in-tanks';
import { loadTankFromLibrary, openMyTanks, placePartAt } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { partsIdentityOf } from './helpers/tank-code';

// The editor's top left shows "v3, changed" once the work is no longer the version published, by
// Share's own test (decision 182): an edit shows the mark at once, a change of only the roles does
// too (decision 177), and a publish takes it away. A fake API stands in for the server.
test.describe.configure({ mode: 'parallel' });

const starter: TankDesign = builtInTanks.avatar_defaults[0];
const mine: TankDesign = { ...starter, id: 'L10000001', name: 'Foam Fortress', author: 'Me' };
delete mine.sourceCode;
// Published as it is now: the parts of the tank, and its one role (the player's).
const link = {
  id: 'pub-1',
  localId: 'L10000001',
  version: 3,
  identity: partsIdentityOf(mine.parts),
  roles: 'player',
};

async function openMenu(page: Page) {
  await page.addInitScript(
    ([tank, links]) => {
      // Seeded once: a reload in the app must not put the first state back.
      if (localStorage.getItem('soaptank.profile.v1')) return;
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          creatorHelpSeen: true,
          tanks: [JSON.parse(tank!)],
          published: JSON.parse(links!),
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
        }),
      );
    },
    [JSON.stringify(mine), JSON.stringify([link])],
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}
const version = (page: Page) => page.getByLabel('Editor tools').locator('.editor-version');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const storedProfile = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));

async function openEditor(page: Page) {
  await openMenu(page);
  await openMyTanks(page);
  await loadTankFromLibrary(page, 'Foam Fortress');
  await expect(version(page)).toHaveText('v3');
}

/** The label sits in the bar, inside the screen, and does not run into the other things there. */
async function expectFits(page: Page, width: number) {
  const box = (await version(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  const sub = (await page.locator('.editor-name-sub').first().boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(sub.x + sub.width + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

for (const [place, size] of [
  ['desktop', { width: 1200, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`${place}: an edit shows "changed" at once, and undoing it back takes it away`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(size);
    await openEditor(page);
    await placePartAt(page, 'Small Bubble', 5, -10);
    await expect(version(page)).toHaveText('v3, changed');
    await expectFits(page, size.width);
    await undo(page).click();
    await expect(version(page)).toHaveText('v3');
    expect(errors).toEqual([]);
  });
}

test('desktop: a change of only the roles shows "changed", and ticking it back takes it away', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await openEditor(page);
  const asEnemy = page.getByTestId('editor-roles').getByRole('checkbox', { name: 'as an enemy' });
  await asEnemy.check();
  await expect(version(page)).toHaveText('v3, changed');
  await asEnemy.uncheck();
  await expect(version(page)).toHaveText('v3');
});

test('phone: a change of only the roles, from the menu, shows "changed" too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditor(page);
  await page.getByRole('button', { name: 'More' }).click();
  const menu = page.getByRole('menu', { name: 'More' });
  await menu.getByRole('menuitemcheckbox', { name: 'Usable as an enemy' }).click();
  await expect(version(page)).toHaveText('v3, changed');
  await expectFits(page, 390);
});

test('a tank published without an identity (an older link) never shows "changed"', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.addInitScript(
    ([tank]) => {
      if (localStorage.getItem('soaptank.profile.v1')) return;
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          creatorHelpSeen: true,
          tanks: [JSON.parse(tank!)],
          published: [{ id: 'pub-1', localId: 'L10000001', version: 3 }],
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
        }),
      );
    },
    [JSON.stringify(mine)],
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await loadTankFromLibrary(page, 'Foam Fortress');
  await placePartAt(page, 'Small Bubble', 5, -10);
  await expect(version(page)).toHaveText('v3');
});

test('a publish takes the mark away: the tank opens as the new version, unchanged', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    // The fake numbers a new version by the ones it holds: three, so the next is v4.
    published: [1, 2, 3].map((version) => ({
      id: 'pub-1',
      version,
      name: 'Foam Fortress',
      code: '',
    })),
  });
  await rememberLogin(page);
  await openEditor(page);
  await placePartAt(page, 'Small Bubble', 5, -10);
  await expect(version(page)).toHaveText('v3, changed');

  await page.getByTestId('editor-publish').click();
  const dialog = page.getByRole('dialog', { name: 'Publish', exact: true });
  await expect(dialog).toContainText('This will be v4');
  await dialog.getByRole('textbox', { name: 'Change note' }).fill('One more bubble');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Publish version' }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  const published = (await storedProfile(page)).published[0];
  expect(published).toMatchObject({ id: 'pub-1', version: 4 });
  expect(published.identity).not.toBe(link.identity);

  // Back in the game (no reload): the tank the link names opens as v4, with no mark.
  await page.getByTestId('workshop-screen').locator('.wk-top > button').first().click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  const entries = page
    .locator('.saved-tanks article')
    .filter({ has: page.getByText('Foam Fortress', { exact: true }) });
  const edits = await entries.count();
  expect(edits).toBeGreaterThan(0);
  const shown: string[] = [];
  for (let at = 0; at < edits; at += 1) {
    await entries.nth(at).getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('.editor-screen')).toBeVisible();
    shown.push((await version(page).textContent()) ?? '');
    await page.getByLabel('Editor tools').getByRole('button', { name: 'Library' }).click();
    await expect(page.locator('.editor-screen')).toHaveCount(0);
  }
  // Exactly the linked copy shows v4 (never "v4, changed"); the old copy was never published.
  expect(shown.filter((label) => label === 'v4')).toHaveLength(1);
  expect(shown.filter((label) => label !== 'v4').every((label) => label === 'Not published')).toBe(
    true,
  );
});
