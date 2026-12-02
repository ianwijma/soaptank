import { readCreatorDesign } from './helpers/creator';
import { exitCreator } from './helpers/creator';
import { waitForMainMenu } from './helpers/main-menu';
import { expect, test } from './helpers/frame-paced-test';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TankDesign } from '../src/game/core/types';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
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
  await page.getByRole('button', { name: 'Actual size', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60000 });
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  await expect(edit).toBeEnabled({ timeout: 15000 });
  await edit.click();
  await page
    .getByRole('dialog', { name: 'Edit your tank?', exact: true })
    .getByRole('button', { name: 'YES', exact: true })
    .click();
  await page
    .getByRole('dialog', { name: 'Upgrade your tank', exact: true })
    .getByRole('button', { name: 'Edit Your Current Tank', exact: true })
    .click();
  await expect(page.locator('.creator')).toBeVisible();
  // The creator shows the calculated class, not the stored one.
  await expect(page.locator('.creator-meters')).toContainText('Class 4');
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
  await page.getByRole('button', { name: 'Actual size', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60000 });
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  await expect(edit).toBeEnabled({ timeout: 15000 });
  await edit.click();
  await page
    .getByRole('dialog', { name: 'Edit your tank?', exact: true })
    .getByRole('button', { name: 'YES', exact: true })
    .click();
  await page
    .getByRole('dialog', { name: 'Upgrade your tank', exact: true })
    .getByRole('button', { name: 'Edit Your Current Tank', exact: true })
    .click();
  await expect(page.locator('.creator')).toBeVisible();
  await page.getByRole('button', { name: 'SAVE', exact: true }).click();
  const alert = page.getByRole('alertdialog', { name: 'Tank creator error' });
  await expect(alert).toContainText('Not enough Gun Points!');
  await alert.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Save your tank' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test(`edit slider: map variants, confirmation, same-level choice and editor cancellation`, async ({
  page,
}) => {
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
  await page.getByRole('button', { name: 'Actual size', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60000 });
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const edit = page.getByRole('button', { name: 'Edit your tank', exact: true });
  await expect(edit).toBeDisabled();
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  await expect(edit).toBeEnabled({ timeout: 15000 });
  await expect.poll(async () => (await edit.boundingBox())!.width).toBeCloseTo(122, 0);
  const map = page.getByRole('button', { name: 'Change map size' });
  await map.click();
  await expect.poll(async () => (await edit.boundingBox())!.width).toBeCloseTo(401.45, 0);
  await map.click();
  await expect.poll(async () => (await edit.boundingBox())!.width).toBeCloseTo(24, 0);
  await map.click();
  await expect.poll(async () => (await edit.boundingBox())!.width).toBeCloseTo(122, 0);
  await edit.click();
  const confirm = page.getByRole('dialog', { name: 'Edit your tank?', exact: true });
  await expect(confirm).toContainText('Your bubble total will restart at the last upgrade point.');
  await page.screenshot();
  await confirm.getByRole('button', { name: 'NO', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(edit).toBeEnabled();
  await edit.focus();
  await edit.press('Space');
  await confirm.getByRole('button', { name: 'YES', exact: true }).click();
  const choice = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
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
  await edit.click();
  await confirm.getByRole('button', { name: 'YES', exact: true }).click();
  await choice
    .getByRole('button', { name: /^Choose / })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('Tank health')).toContainText('27 of 2000 health');
  expect(errors).toEqual([]);
});
