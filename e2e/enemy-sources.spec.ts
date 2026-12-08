import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign } from '../src/game/core/types';
import { openGame, watchForPageErrors } from './helpers/journey/app';

const tanks: { enemy_tanks: TankDesign[] } = builtInTanks;
const BUILT_IN = tanks.enemy_tanks.length;
const mine = tanks.enemy_tanks.slice(0, 3).map((tank, index) => ({
  ...tank,
  id: `my-enemy-${index}`,
  name: `My guard ${index + 1}`,
}));

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Enemy sources' });
const total = (page: Page) => dialog(page).getByTestId('pool-total');
const storedChoice = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).enemySources);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (profile) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile));
    },
    { version: 3, tanks: test.info().title.includes('no saved tank') ? [] : mine },
  );
});

test('with no saved tank the mixes that need one cannot be chosen', async ({ page }) => {
  await openGame(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(dialog(page).getByRole('radio', { name: 'Built-in only' })).toBeChecked();
  await expect(dialog(page).getByRole('radio', { name: 'Mixed' })).toBeDisabled();
  await expect(dialog(page).getByRole('radio', { name: 'Community only' })).toBeDisabled();
  await expect(dialog(page).getByRole('checkbox', { name: /My enemy tanks/ })).toBeDisabled();
  await expect(total(page)).toHaveText(String(BUILT_IN));
});

test('the screen shows the pool of the choice and a tier chart that follows it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  // A new profile: built-in tanks only, and the saved tanks are on offer.
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByRole('radio', { name: 'Built-in only' })).toBeChecked();
  await expect(total(page)).toHaveText(String(BUILT_IN));
  const counts = async () =>
    (await dialog(page).locator('.sources-count').allTextContents()).map(Number);
  expect((await counts()).reduce((sum, n) => sum + n, 0)).toBe(BUILT_IN);
  expect(await counts()).toHaveLength(6);

  // Switching the library on mixes the tanks in, and the chart counts them.
  const library = dialog(page).getByRole('checkbox', { name: /My enemy tanks/ });
  await library.check();
  await expect(dialog(page).getByRole('radio', { name: 'Mixed' })).toBeChecked();
  await expect(total(page)).toHaveText(String(BUILT_IN + mine.length));
  expect((await counts()).reduce((sum, n) => sum + n, 0)).toBe(BUILT_IN + mine.length);
  await expect(dialog(page).locator('.sources-chips li[data-mine="true"]').first()).toHaveText(
    'My guard 1',
  );

  // Community only drops the built-in tanks; they cannot be dropped with nothing to replace them.
  await dialog(page).getByRole('radio', { name: 'Community only' }).check();
  await expect(total(page)).toHaveText(String(mine.length));
  await expect(dialog(page).getByRole('checkbox', { name: /Built-in tanks/ })).not.toBeChecked();
  await dialog(page).getByRole('radio', { name: 'Built-in only' }).check();
  await expect(total(page)).toHaveText(String(BUILT_IN));
  // The tile follows the pool: with Built-in only no saved tank is in it, so it is off, and
  // switching it on again goes back to Mixed.
  await expect(library).not.toBeChecked();
  await expect(dialog(page).getByRole('checkbox', { name: /Built-in tanks/ })).toBeDisabled();
  await library.check();
  await expect(dialog(page).getByRole('radio', { name: 'Mixed' })).toBeChecked();
  // With no saved source left, a mix with saved tanks has nothing to mix: back to built-in only.
  await library.uncheck();
  await expect(dialog(page).getByRole('radio', { name: 'Built-in only' })).toBeChecked();
  // Picking a mix with saved tanks switches the library on.
  await dialog(page).getByRole('radio', { name: 'Community only' }).check();
  await expect(library).toBeChecked();
  await expect(total(page)).toHaveText(String(mine.length));
  await library.uncheck();
  await expect(dialog(page).getByRole('radio', { name: 'Built-in only' })).toBeChecked();
  await expect(dialog(page).getByRole('checkbox', { name: /Built-in tanks/ })).toBeDisabled();

  // The weekly pack's tile (decision 173) replaced the "Coming with the workshop" placeholder; with
  // no pack subscribed it cannot be chosen. Its own spec is `weekly-pack-source.spec.ts`, and the
  // subscribed tanks have `subscribed-enemies.spec.ts`.
  await expect(dialog(page).getByText('Coming with the workshop')).toHaveCount(0);
  await expect(dialog(page).getByRole('checkbox', { name: /Weekly pack/ })).toBeDisabled();

  // Reset puts it back to built-in only.
  await library.check();
  await dialog(page).getByRole('button', { name: 'Reset to built-in only' }).click();
  await expect(dialog(page).getByRole('radio', { name: 'Built-in only' })).toBeChecked();
  await expect(library).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('the choice is kept when the run starts and not when the screen closes', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await dialog(page)
    .getByRole('checkbox', { name: /My enemy tanks/ })
    .check();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await storedChoice(page)).toEqual({ mix: 'builtin', sources: [] });

  // It opens again with what the profile keeps, then Community only is played.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(dialog(page).getByRole('radio', { name: 'Built-in only' })).toBeChecked();
  await dialog(page)
    .getByRole('checkbox', { name: /My enemy tanks/ })
    .check();
  await dialog(page).getByRole('radio', { name: 'Community only' }).check();
  await dialog(page).getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  expect(await storedChoice(page)).toEqual({ mix: 'community', sources: ['library'] });
  expect(errors).toEqual([]);
});
