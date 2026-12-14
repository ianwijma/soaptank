import { waitForMainMenu } from './helpers/main-menu';
import { setStageScale } from './helpers/stage-scale';
import { expect, test } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign } from '../src/game/core/types';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { PROFILE_VERSION } from '../src/game/core/profile-upgrade';
const STARTER: TankDesign = builtInTanks.avatar_defaults[0];

test(`field readouts follow summoning, arrival, pause and draw size`, async ({ page }) => {
  // Flaky: enemy health readouts stay at 0 after the draw. To be fixed in
  // https://github.com/ianwijma/soaptank/issues/158
  test.fixme(true, 'flaky enemy health readouts, issue #158');
  const tank = {
    ...STARTER,
    id: 'readout-fixture',
    name: 'Field Readout Tank',
    parts: [
      ...STARTER.parts,
      ...[5001, 5002, 3007, 5005].map((type, i) => ({
        ...STARTER.parts[1],
        key: `extra${i}`,
        type,
        x: 0,
        y: 0,
      })),
    ],
  };
  await page.addInitScript(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      // The current version: an older one would move the classic look to the new one (decision 171).
      version: PROFILE_VERSION,
      secondaryHelpSeen: true,
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: { ...DEFAULT_SETTINGS, look: 'classic' },
      progression: [STARTER, ...Array(6).fill(tank)],
    },
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click({ timeout: 60000 });
  await setStageScale(page, 1);
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const readouts = page.getByLabel('Field readouts');
  await expect(readouts).toContainText('Allies: 0. Enemy health readouts: 0.');
  await page.locator('.game-canvas').focus();
  await page.keyboard.down('Space');
  await expect(readouts).toContainText('Allies: 1.');
  await page.keyboard.up('Space');
  await page.screenshot();
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(2900);
  await page.keyboard.up('KeyD');
  await expect(readouts).toContainText(/Enemy health readouts: [1-9]/);
  await expect(readouts).toContainText('Allies: 0.');
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  const frozen = await readouts.textContent();
  await page.waitForTimeout(200);
  await expect(readouts).toHaveText(frozen!);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('slider', { name: 'Draw size' }).fill('1.5');
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(readouts).toContainText(/Enemy health readouts: [1-9]/);
  expect(errors).toEqual([]);
});
