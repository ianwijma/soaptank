import { expect, type Page } from '@playwright/test';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { PROFILE_VERSION } from '../../src/game/core/profile-version';
import type { TankDesign } from '../../src/game/core/types';
import { builtInTanks } from './built-in-tanks';
import { visitAdjacentFieldAndReturn } from './field-travel';
import { waitForMainMenu } from './main-menu';
import { setStageScale } from './stage-scale';

/** The starter avatar of the data, the first tank of every run. */
export const STARTER: TankDesign = builtInTanks.avatar_defaults[0];

/** A tank of the built-in data by its id (avatar defaults and enemies). */
export function builtInTank(pick: (tank: TankDesign) => boolean): TankDesign {
  const found = [...builtInTanks.avatar_defaults, ...builtInTanks.enemy_tanks].find(pick);
  if (!found) throw new Error('No such built-in tank.');
  return found;
}

/** A profile that holds `progression`: the run it starts continues from the last tank. */
export async function seedProgression(
  page: Page,
  progression: TankDesign[],
  /** More of the stored profile: library tanks, published links. */
  more: Record<string, unknown> = {},
) {
  await page.addInitScript(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      // The current version: an older one would move the classic look to the new one (decision 171).
      version: PROFILE_VERSION,
      tankViewerHelpSeen: true,
      creatorHelpSeen: true,
      secondaryHelpSeen: true, // The dedicated help flow covers its first-time interruption.
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: { ...DEFAULT_SETTINGS, look: 'classic' },
      progression,
      ...more,
    },
  );
}

/**
 * Starts a run from a seeded progression ("Use saved avatars from previous game") and stands in the
 * start field with the Edit control available. `address` is the page to load (`/` by default).
 */
export async function startSeededRun(
  page: Page,
  progression: TankDesign[],
  address = '/',
  more: Record<string, unknown> = {},
) {
  await seedProgression(page, progression, more);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(address);
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({
    timeout: 60000,
  });
  await setStageScale(page, 1);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click({ timeout: 60000 });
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

/** From the run's Edit control to the editor on the current tank (the Edit menu's first button). */
export async function openCurrentTankEditor(
  page: Page,
  edit = page.getByRole('button', { name: 'Edit your tank', exact: true }),
) {
  await edit.click();
  await page
    .getByRole('dialog', { name: 'Upgrade your tank', exact: true })
    .getByRole('button', { name: 'Edit Your Current Tank', exact: true })
    .click();
}
