import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { readCreatorDesign } from './helpers/creator';
import { watchForPageErrors } from './helpers/journey/app';
import { loadTankFromLibrary, openMyTanks } from './helpers/journey/legacy-editor';
import { waitForMainMenu } from './helpers/main-menu';

// The tank in the address (docs/v2-plan.md, section 4, "Which tank"): the editor and the arena take
// the tank from `?tank=local:<id>`, so a reload returns to it, and a link to a tank the library does
// not have says so and opens what the address names without one.
test.describe.configure({ mode: 'parallel' });

const data = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'));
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
  expect((await readCreatorDesign(page)).name).toBe(player.name);

  await page.reload();
  await pressPlay(page);
  await expect(page.locator('.creator')).toBeVisible();
  expect(where(page)).toEqual({ path: '/editor', tank: 'local:L10000001' });
  expect((await readCreatorDesign(page)).name).toBe(player.name);
  expect((await readCreatorDesign(page)).parts).toEqual(player.parts);
  await expect(notice(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a new tank has no tank in the address', async ({ page }) => {
  await withLibrary(page);
  await page.goto('/editor');
  await pressPlay(page);
  await expect(page.locator('.creator')).toBeVisible();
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
  await expect(page.locator('.creator')).toBeVisible();
  // The address names what is shown: a new tank.
  await expect.poll(() => where(page)).toEqual({ path: '/editor', tank: null });
  await expect(notice(page)).toContainText('This tank is not in your library');
  await expect(notice(page)).toContainText('workshop');
  expect((await readCreatorDesign(page)).parts).toEqual([]);
  await notice(page).getByRole('button', { name: 'DISMISS' }).click();
  await expect(notice(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Back from a link to a tank that is gone leaves it, and does not stop on it', async ({
  page,
}) => {
  await withLibrary(page);
  await page.goto('/');
  await page.goto('/editor?tank=local:L99999999');
  await pressPlay(page);
  await expect(page.locator('.creator')).toBeVisible();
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
  await expect(page.locator('.creator')).toBeVisible();
  expect((await readCreatorDesign(page)).name).toBe(odd.name);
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
