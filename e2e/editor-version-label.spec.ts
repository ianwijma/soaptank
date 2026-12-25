import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import type { TankDesign } from '../src/game/core/types';
import { fakeAccountApi, defaultAccount, rememberLogin } from './helpers/account-fake';
import { builtInTanks } from './helpers/built-in-tanks';
import { loadTankFromLibrary, openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

// The editor's top left shows "The tank's name and its current version" (plan, workstream E, "Top
// left"): a published tank shows the newest version published, a tank never published shows "Not
// published". A fake API stands in for the server (`helpers/account-fake.ts`).
test.describe.configure({ mode: 'parallel' });

const starter: TankDesign = builtInTanks.avatar_defaults[0];
const mine: TankDesign = { ...starter, id: 'L10000001', name: 'Foam Fortress', author: 'Me' };
delete mine.sourceCode;

async function openMenu(page: Page, published: { id: string; localId: string; version: number }[]) {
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
    [JSON.stringify(mine), JSON.stringify(published)],
  );
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
}
const version = (page: Page) => page.getByLabel('Editor tools').locator('.editor-version');
const storedProfile = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));

for (const [place, size] of [
  ['desktop', { width: 1200, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`${place}: a tank never published shows "Not published", a published one its version`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize(size);
    await openMenu(page, []);
    await openMyTanks(page);
    await loadTankFromLibrary(page, 'Foam Fortress');
    await expect(version(page)).toHaveText('Not published');
    await expect(version(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test(`${place}: a published tank shows the newest version published`, async ({ page }) => {
    await page.setViewportSize(size);
    await openMenu(page, [{ id: 'pub-1', localId: 'L10000001', version: 3 }]);
    await openMyTanks(page);
    await loadTankFromLibrary(page, 'Foam Fortress');
    await expect(version(page)).toHaveText('v3');
    // The label sits in the bar beside the name, inside the screen.
    const box = (await version(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  });
}

test('publishing a new version updates the label, with no reload', async ({ page }) => {
  await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    published: [{ id: 'pub-1', version: 1, name: 'Foam Fortress', code: '' }],
  });
  await rememberLogin(page);
  await openMenu(page, [{ id: 'pub-1', localId: 'L10000001', version: 1 }]);
  await openMyTanks(page);
  await loadTankFromLibrary(page, 'Foam Fortress');
  await expect(version(page)).toHaveText('v1');

  await page.getByTestId('editor-publish').click();
  const dialog = page.getByRole('dialog', { name: 'Publish', exact: true });
  await expect(dialog).toContainText('This will be v2');
  await dialog.getByRole('textbox', { name: 'Change note' }).fill('Stronger shell');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Publish version' }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  const link = (await storedProfile(page)).published[0];
  expect(link).toMatchObject({ id: 'pub-1', version: 2 });

  // Back in the game (no reload), the tank that was published opens as v2.
  await page.getByTestId('workshop-screen').locator('.wk-top > button').first().click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  const entries = page
    .locator('.saved-tanks article')
    .filter({ has: page.getByText('Foam Fortress', { exact: true }) });
  const edits = await entries.count();
  expect(edits).toBeGreaterThan(0);
  // The publish saved first, so the library holds the old copy and the new one. The link names
  // the new one: exactly one entry shows v2 and every other copy shows "Not published".
  const shown: string[] = [];
  for (let at = 0; at < edits; at += 1) {
    await entries.nth(at).getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('.editor-screen')).toBeVisible();
    shown.push((await version(page).textContent()) ?? '');
    await page.getByLabel('Editor tools').getByRole('button', { name: 'Library' }).click();
    await expect(page.locator('.editor-screen')).toHaveCount(0);
  }
  expect(shown.filter((label) => label === 'v2')).toHaveLength(1);
  expect(shown.filter((label) => label !== 'v2').every((label) => label === 'Not published')).toBe(
    true,
  );
});
