import type { Page } from '@playwright/test';
import { openRunSetup, waitForMainMenu } from './helpers/main-menu';
import { setStageScale } from './helpers/stage-scale';
import { expect, test } from './helpers/frame-paced-test';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign } from '../src/game/core/types';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { PROFILE_VERSION } from '../src/game/core/profile-version';
const STARTER: TankDesign = builtInTanks.avatar_defaults[0];

/** A profile whose run continues with a tank that carries a secondary weapon (the shield). */
async function seedProfile(page: Page) {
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
      // The current version: an older one would move the classic look to the new one (decision 171).
      version: PROFILE_VERSION,
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: { ...DEFAULT_SETTINGS, look: 'classic' },
      progression: [STARTER, ...Array(6).fill(guard)],
    },
  );
}

/** Starts the continued run and opens the creator on the current tank, through the edit menu. */
async function openCreatorInRun(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  // The second time there is a saved run: a new one starts over it.
  await openRunSetup(page);
  await setStageScale(page, 1);
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0); // Initial PlaceAvatar branch does not show help.
  await page.locator('.game-canvas').focus();
  await page.keyboard.down('Space');
  await visitAdjacentFieldAndReturn(page);
  await page.keyboard.up('Space');
  await page.getByRole('button', { name: 'Edit your tank', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Your Current Tank', exact: true }).click();
}

// "a second save, after Return to editing behind the pending secondary help, is equipped" was
// retired in row E21: the new editor's save in a run leaves the editor at once, so there is no
// "Tank saved" dialog to return from and no second save behind pending help. The tank being
// equipped by a save is guarded by `e2e/editor-run.spec.ts` "a save in a run puts the edited tank
// into the run and leaves the editor", and the help after a save by the test below.

test(`secondary help pauses on avatar replacement and persists before closing`, async ({
  page,
}) => {
  await seedProfile(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const enter = async () => {
    await openCreatorInRun(page);
    await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
    await expect(page.locator('.editor-screen')).toHaveCount(0);
  };
  await enter();
  const help = page.getByRole('dialog', { name: 'Secondary weapon help' });
  await expect(help).toBeVisible();
  await expect(help).toContainText('You have a secondary weapon');
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).secondaryHelpSeen,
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
