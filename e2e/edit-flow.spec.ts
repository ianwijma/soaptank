import type { Page } from '@playwright/test';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { chooseUpgrade, playUntilUpgradeOffered, startNewGame } from './helpers/journey/play';
import { chooseSetting, closeSettings, openSettings } from './helpers/journey/settings';
import { readCreatorDesign } from './helpers/creator';
import { exitCreator } from './helpers/creator';
import { waitForMainMenu } from './helpers/main-menu';
import { setStageScale } from './helpers/stage-scale';
import { expect, test } from './helpers/frame-paced-test';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TankDesign } from '../src/game/core/types';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });
const STARTER: TankDesign = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'))
  .avatar_defaults[0];

test(`in-run save refuses a build over the level's class, with the editor's own message`, async ({
  page,
}) => {
  // A saved tank whose build is class 4 sits in a level-1 run (the most a level-1 tank may be is
  // class 2). It is never edited in the creator, so only the save can notice.
  const big: TankDesign = JSON.parse(
    readFileSync(resolve('src/game/data/tanks.json'), 'utf8'),
  ).avatar_defaults.find((tank: TankDesign) => tank.classId === 4);
  expect(big).toBeDefined();
  await page.addInitScript(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      version: 1,
      tankViewerHelpSeen: true,
      creatorHelpSeen: true,
      secondaryHelpSeen: true,
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: DEFAULT_SETTINGS,
      progression: [STARTER, { ...big, id: 'big-at-level-one', classId: 1 }],
    },
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await setStageScale(page, 1);
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60000 });
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  await expect(edit).toBeEnabled({ timeout: 15000 });
  await edit.click();
  await page
    .getByRole('dialog', { name: 'Upgrade your tank', exact: true })
    .getByRole('button', { name: 'Edit Your Current Tank', exact: true })
    .click();
  await expect(page.locator('.creator')).toBeVisible();
  // The creator shows the calculated class, not the stored one.
  await expect(page.locator('.creator-meters')).toContainText('Class 4');
  // A player-role tank shows the level it can be used from.
  await expect(page.locator('.creator-meters')).toContainText(/Usable from level \d/);
  await page.getByRole('button', { name: 'SAVE', exact: true }).click();
  const alert = page.getByRole('alertdialog', { name: 'Tank creator error' });
  await expect(alert).toContainText('Exceeds maximum tank size');
  await alert.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Save your tank' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test(`in-run save judges an enemy-flagged progression tank by the player's gun points`, async ({
  page,
}) => {
  // A profile file can hold a design flagged as an enemy in the progression. Edited in a run it is
  // the player's tank: Talon (class 1, 9 gun points) must not get the enemy budget (19 at level 1).
  const talon: TankDesign = JSON.parse(
    readFileSync(resolve('src/game/data/tanks.json'), 'utf8'),
  ).enemy_tanks.find((tank: TankDesign) => tank.id === 'E10000046');
  expect(talon).toBeDefined();
  expect(talon.avatar).toBe(false);
  await page.addInitScript(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      version: 1,
      tankViewerHelpSeen: true,
      creatorHelpSeen: true,
      secondaryHelpSeen: true,
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: DEFAULT_SETTINGS,
      progression: [STARTER, talon],
    },
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await setStageScale(page, 1);
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60000 });
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  await expect(edit).toBeEnabled({ timeout: 15000 });
  await edit.click();
  await page
    .getByRole('dialog', { name: 'Upgrade your tank', exact: true })
    .getByRole('button', { name: 'Edit Your Current Tank', exact: true })
    .click();
  await expect(page.locator('.creator')).toBeVisible();
  // Played as the player's here, but not a player-role tank: no usable level.
  await expect(page.locator('.creator-meters')).not.toContainText('Usable');
  await page.getByRole('button', { name: 'SAVE', exact: true }).click();
  const alert = page.getByRole('alertdialog', { name: 'Tank creator error' });
  await expect(alert).toContainText('Not enough Gun Points!');
  await alert.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Save your tank' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** A run at level 6 with the guarded tank, standing in the start field with Edit available. */
async function startGuardedRun(page: Page) {
  const guard = {
    ...STARTER,
    id: 'guard',
    name: 'Guarded Minnow',
    parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'forcefield', type: 5005, x: 0, y: 0 }],
  };
  await page.addInitScript(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      version: 1,
      tankViewerHelpSeen: true,
      creatorHelpSeen: true,
      secondaryHelpSeen: true, // The dedicated help flow covers its first-time interruption.
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: DEFAULT_SETTINGS,
      progression: [STARTER, ...Array(6).fill(guard)],
    },
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({
    timeout: 60000,
  });
  await setStageScale(page, 1);
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60000 });
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  await expect(edit).toBeDisabled();
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  await expect(edit).toBeEnabled({ timeout: 15000 });
  return { edit, errors };
}

test(`edit slider: map variants, direct edit menu, same-level choice and editor cancellation`, async ({
  page,
}) => {
  const { edit, errors } = await startGuardedRun(page);
  await expect.poll(async () => (await edit.boundingBox())!.width).toBeCloseTo(122, 0);
  const map = page.getByRole('button', { name: 'Change map size' });
  await map.click();
  await expect.poll(async () => (await edit.boundingBox())!.width).toBeCloseTo(401.45, 0);
  await map.click();
  await expect.poll(async () => (await edit.boundingBox())!.width).toBeCloseTo(24, 0);
  await map.click();
  await expect.poll(async () => (await edit.boundingBox())!.width).toBeCloseTo(122, 0);
  // There is no confirm dialog (maintainer, 2026-12-03): Edit opens the edit menu straight away,
  // by click and by the keyboard alike.
  const choice = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await edit.click();
  await expect(choice).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Edit your tank?', exact: true })).toHaveCount(0);
  await page.screenshot();
  await choice.getByRole('button', { name: 'Edit Your Current Tank', exact: true }).click();
  await exitCreator(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(edit).toBeEnabled();
  await edit.focus();
  await edit.press('Space');
  await expect(choice).toBeVisible();
  await choice.getByRole('button', { name: 'Edit Your Current Tank', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Exit tank creator', exact: true })).toBeVisible();
  const categories = page.getByRole('group', { name: 'Part categories' });
  await expect(categories.getByRole('button')).toHaveCount(4);
  const primary = categories.getByRole('button', { name: 'Primary', exact: true });
  await primary.click();
  await expect(primary).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Place Basic Cannon', exact: true })).toBeVisible();
  await categories.getByRole('button', { name: 'Body', exact: true }).click();
  const snapshot = () => readCreatorDesign(page);
  const beforeViewer = await snapshot();
  await page.getByRole('button', { name: 'Load a Tank...', exact: true }).click();
  const viewer = page.locator('.tank-viewer');
  await expect(viewer).toHaveAttribute('data-viewer-type', 'Avatar');
  await expect(viewer).toHaveAttribute('data-viewer-ready', 'true');
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Return to Tank Creator', exact: true }).click();
  const returned = await snapshot();
  expect(returned.name).toBe(beforeViewer.name);
  expect(returned.parts).toEqual(beforeViewer.parts);
  await page.getByRole('button', { name: 'Load a Tank...', exact: true }).click();
  await expect(viewer).toHaveAttribute('data-viewer-ready', 'true');
  const first = viewer.locator('.viewer-select-tank').first(),
    label = await first.getAttribute('aria-label');
  await first.click();
  await page
    .getByRole('dialog', { name: `${label}?`, exact: true })
    .getByRole('button', { name: 'Yes', exact: true })
    .click();
  await expect(page.locator('.creator')).toBeVisible();
  await exitCreator(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(edit).toBeEnabled();
  // The guarded tank is full at 50 health. The edit keeps that number and growth as they are; only
  // the maximum becomes the chosen build's (Assassin has 180). The edit menu is the whole list, in
  // groups by tier: open them all, then pick Assassin.
  await expect(page.getByLabel('Tank health')).toContainText(
    'Guarded Minnow: 50 of 50 health. Growth 0 of 2000. 2000 Bubbles left.',
  );
  await edit.click();
  const closed = choice.locator('.upgrade-group-head[aria-expanded="false"]');
  while (await closed.count()) await closed.first().click();
  await choice.getByRole('button', { name: 'Choose Assassin', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('Tank health')).toContainText(
    'Assassin: 50 of 180 health. Growth 0 of 2000. 2000 Bubbles left.',
  );
  expect(errors).toEqual([]);
});

test(`edit menu: Back and Escape return to the game with nothing changed`, async ({ page }) => {
  test.setTimeout(120000);
  const { edit, errors } = await startGuardedRun(page);
  const choice = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  const back = choice.getByRole('button', { name: 'Back', exact: true });
  const health = page.getByLabel('Tank health');
  const profile = () => page.evaluate(() => localStorage.getItem('soaptank.profile.v1'));
  const map = page.locator('#map-description');
  const before = { health: await health.textContent(), profile: await profile() };
  expect(before.health).toContain('Guarded Minnow: 50 of 50 health. Growth 0 of 2000.');

  // Back: a visible, keyboard-focusable button that closes the menu and resumes the game.
  await edit.click();
  await expect(choice).toBeVisible();
  await expect(back).toBeVisible();
  await expect(choice.getByRole('button', { name: 'Edit Your Current Tank' })).toBeVisible();
  await back.focus();
  await expect(back).toBeFocused();
  await page.screenshot({ path: test.info().outputPath('edit-menu-with-back.png') });
  await back.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(edit).toBeEnabled();
  await expect(health).toHaveText(before.health!);
  expect(await profile()).toBe(before.profile);
  // The game runs again: the tank can drive into the next field and back.
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  await expect(map).toContainText('Position (0, 0)');

  // Back by keyboard alone (Tab to the button, Space), then Escape from a fresh menu.
  await expect(edit).toBeEnabled({ timeout: 15000 });
  await edit.focus();
  await edit.press('Space');
  await expect(choice).toBeVisible();
  await back.focus();
  await back.press('Space');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await edit.click();
  await expect(choice).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(edit).toBeEnabled();
  await expect(health).toHaveText(before.health!);
  expect(await profile()).toBe(before.profile);
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  expect(errors).toEqual([]);
});

test(`upgrade menu after a full growth bar has no Back button and Escape does not close it`, async ({
  page,
}) => {
  // Playing to an upgrade takes a CI runner far longer than a desktop.
  test.slow();
  const errors = watchForPageErrors(page);
  await openGame(page);
  await openSettings(page);
  await chooseSetting(page, 'Efficiency Mode (Slow Computers)', 'On');
  await closeSettings(page);
  await startNewGame(page);
  await playUntilUpgradeOffered(page);
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu.getByRole('button', { name: /^Choose / }).first()).toBeEnabled();
  await expect(menu.getByRole('button', { name: 'Back', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toBeVisible();
  await menu.press('Escape');
  await expect(menu).toBeVisible();
  // An upgrade must be chosen.
  await chooseUpgrade(page);
  expect(errors).toEqual([]);
});
