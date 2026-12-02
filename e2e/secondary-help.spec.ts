import { saveCreator } from './helpers/creator';
import { waitForMainMenu } from './helpers/main-menu';
import { expect, test } from './helpers/frame-paced-test';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TankDesign } from '../src/game/core/types';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
const STARTER: TankDesign = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'))
  .avatar_defaults[0];

test(`secondary help pauses on avatar replacement and persists before closing`, async ({
  page,
}) => {
  const guard = {
    ...STARTER,
    id: 'guard-shield',
    name: 'Guarded shield tank',
    parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'shield', type: 3010, x: 0, y: 0 }],
  };
  await page.addInitScript(
    (profile) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile));
    },
    {
      version: 1,
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: DEFAULT_SETTINGS,
      progression: [STARTER, ...Array(6).fill(guard)],
    },
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const enter = async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Play' }).click();
    await waitForMainMenu(page);
    await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60000 });
    await page.getByRole('button', { name: 'Actual size', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
    await page
      .getByRole('dialog', { name: 'Choose your tanks' })
      .getByRole('button', { name: 'PLAY', exact: true })
      .click();
    await expect(page.locator('.game-canvas canvas')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0); // Initial PlaceAvatar branch does not show help.
    await page.locator('.game-canvas').focus();
    await page.keyboard.down('Space');
    await visitAdjacentFieldAndReturn(page);
    await page.keyboard.up('Space');
    await page.getByRole('button', { name: 'Edit your tank', exact: true }).click();
    await page.getByRole('button', { name: 'YES', exact: true }).click();
    await page.getByRole('button', { name: 'Edit Your Current Tank', exact: true }).click();
    await saveCreator(page);
  };
  await enter();
  const help = page.getByRole('dialog', { name: 'Secondary weapon help' });
  await expect(help).toBeVisible();
  await expect(help).toContainText('You have a secondary weapon');
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('soaptank.profile.v1.1')!).secondaryHelpSeen,
    ),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await page.keyboard.press('KeyP');
  await expect(help).toBeVisible();
  const health = await page.getByLabel('Tank health').textContent();
  await page.waitForTimeout(300);
  await expect(page.getByLabel('Tank health')).toHaveText(health!);
  await page.screenshot();
  await help.getByRole('button', { name: 'Close secondary weapon help' }).click();
  await expect(help).toHaveCount(0);
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await page.keyboard.press('KeyP');
  // Help closed with its Close button stays closed when the game is entered again.
  await enter();
  await expect(help).toHaveCount(0);
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
