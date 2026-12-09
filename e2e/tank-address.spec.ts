import { builtInTanks } from './helpers/built-in-tanks';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { loadTankFromLibrary, openMyTanks, readEditorParts } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

// The tank in the address (docs/v2-plan.md, section 4, "Which tank"): the editor and the arena take
// the tank from `?tank=local:<id>`, so a reload returns to it, and a link to a tank the library does
// not have says so and opens what the address names without one.
test.describe.configure({ mode: 'parallel' });

const data = builtInTanks;
const player: TankDesign = { ...data.avatar_defaults[0], id: 'L10000001', name: 'Address one' };
const enemy: TankDesign = { ...data.enemy_tanks[0], id: 'L10000002', name: 'Address two' };
delete player.sourceCode;
delete enemy.sourceCode;

/** A profile with the two tanks in its library, put in before the page loads. */
async function withLibrary(page: Page, more: TankDesign[] = []) {
  await page.addInitScript(
    (tanks) =>
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          creatorHelpSeen: true,
          tanks,
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
        }),
      ),
    [player, enemy, ...more],
  );
}
async function pressPlay(page: Page) {
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
}
const where = (page: Page) => {
  const url = new URL(page.url());
  return { path: url.pathname, tank: url.searchParams.get('tank') };
};
const notice = (page: Page) => page.locator('.address-notice').filter({ hasText: /tank/ });
const shownName = (page: Page) => page.getByLabel('Editor tools').locator('.editor-rename');

test('a library tank opened for editing is in the address, and a reload returns to it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withLibrary(page);
  await page.goto('/');
  await pressPlay(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
  await loadTankFromLibrary(page, player.name);
  expect(where(page)).toEqual({ path: '/editor', tank: 'local:L10000001' });
  await expect(shownName(page)).toHaveText(player.name);

  await page.reload();
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(where(page)).toEqual({ path: '/editor', tank: 'local:L10000001' });
  await expect(shownName(page)).toHaveText(player.name);
  expect(await readEditorParts(page)).toEqual(player.parts);
  await expect(notice(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a new tank has no tank in the address', async ({ page }) => {
  await withLibrary(page);
  await page.goto('/editor');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(where(page)).toEqual({ path: '/editor', tank: null });
  await expect(notice(page)).toHaveCount(0);
});

test('a link to a tank the library does not have opens a new tank and says so', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withLibrary(page);
  await page.goto('/editor?tank=local:L99999999');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  // The address names what is shown: a new tank.
  await expect.poll(() => where(page)).toEqual({ path: '/editor', tank: null });
  await expect(notice(page)).toContainText('This tank is not in your library');
  await expect(notice(page)).toContainText('workshop');
  expect(await readEditorParts(page)).toEqual([]);
  await notice(page).getByRole('button', { name: 'DISMISS' }).click();
  await expect(notice(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the notice for a tank that is not on this device offers the workshop, and the button opens it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withLibrary(page);
  await page.goto('/editor?tank=local:L99999999');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(notice(page)).toContainText('This tank is not in your library');
  // The old words promised a workshop "later": now there is a way to it.
  await expect(notice(page)).not.toContainText('will be');
  await notice(page).getByRole('button', { name: 'WORKSHOP' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
  // The notice is spent once the way was taken.
  await expect(page.locator('.address-notice')).toBeEmpty();
  expect(errors).toEqual([]);
});

test('the notice that offers the workshop goes when the player leaves the screen it was for', async ({
  page,
}) => {
  await withLibrary(page);
  await page.goto('/editor?tank=local:L99999999');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(notice(page).getByRole('button', { name: 'WORKSHOP' })).toBeVisible();
  await page
    .getByLabel('Editor tools')
    .getByRole('button', { name: /^(Menu|Library)$/ })
    .click();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  // Left behind, the button would act on a screen it knows nothing about.
  await expect(page.locator('.address-notice')).toBeEmpty();
});

test('the same notice in the arena offers the workshop too', async ({ page }) => {
  await withLibrary(page);
  await page.goto('/arena?tank=local:L99999999');
  await pressPlay(page);
  await expect(notice(page)).toContainText('This tank is not in your library');
  await notice(page).getByRole('button', { name: 'WORKSHOP' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
});

test('Back from a link to a tank that is gone leaves it, and does not stop on it', async ({
  page,
}) => {
  await withLibrary(page);
  await page.goto('/');
  await page.goto('/editor?tank=local:L99999999');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect.poll(() => where(page)).toEqual({ path: '/editor', tank: null });
  // The link was rewritten, not pushed on: the entry before it is next.
  await page.goBack();
  await expect.poll(() => where(page).path).toBe('/');
});

test('a tank whose id holds odd characters is in the address and a reload returns to it', async ({
  page,
}) => {
  const odd: TankDesign = { ...player, id: 'L+1 a&b', name: 'Odd id' };
  await withLibrary(page, [odd]);
  await page.goto('/');
  await pressPlay(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
  await loadTankFromLibrary(page, odd.name);
  await expect.poll(() => where(page)).toEqual({ path: '/editor', tank: 'local:L+1 a&b' });
  await page.reload();
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(shownName(page)).toHaveText(odd.name);
  await expect(notice(page)).toHaveCount(0);
});

test('the arena takes a player tank from the address and keeps it there', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await withLibrary(page);
  await page.goto('/arena?tank=local:L10000001');
  await pressPlay(page);
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible();
  expect(where(page)).toEqual({ path: '/arena', tank: 'local:L10000001' });
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await pressPlay(page);
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible();
  expect(where(page)).toEqual({ path: '/arena', tank: 'local:L10000001' });
  expect(errors).toEqual([]);
});

test('the arena cannot drive an enemy tank, or one the library lacks, and says so', async ({
  page,
}) => {
  await withLibrary(page);
  await page.goto('/arena?tank=local:L10000002');
  await pressPlay(page);
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible();
  await expect.poll(() => where(page)).toEqual({ path: '/arena', tank: null });
  await expect(notice(page)).toContainText('enemy tank and cannot be driven');
  await notice(page).getByRole('button', { name: 'DISMISS' }).click();
  await page.goto('/arena?tank=local:L99999999');
  await pressPlay(page);
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible();
  await expect.poll(() => where(page)).toEqual({ path: '/arena', tank: null });
  await expect(notice(page)).toContainText('This tank is not in your library');
});
