import { expect, test } from '@playwright/test';
import { shieldTurretCaller } from '../tests/fixtures/shield-turret-caller';
import { waitForMainMenu } from './helpers/main-menu';
import { readCreatorDesign, saveCreator } from './helpers/creator';

test(`valid Shield Turrets creator save enables the optional local-enemy caller`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'shield-caller.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(shieldTurretCaller())),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const design = await readCreatorDesign(page);
  expect(design.classId).toBe(3); // Calculated from the numeric size of the bodies.
  expect(design.parts.at(-1)!.type).toBe(4032);
  // The unit proof validates this exact layout and class. Its typed-in numbers (life 20,
  // reward 5, speed 2) are replaced by the calculated ones when it opens.
  expect(design.parts).toEqual(shieldTurretCaller().parts);
  expect(design).toMatchObject({ avatar: false, life: 56, reward: 14, speed: 0.5 });
  await page.locator('.creator').screenshot();
  await saveCreator(page, { name: 'Saved Shield Caller' });
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks.find(
      (tank: { id: string }) => tank.id === 'L10000001',
    ),
  );
  expect(saved).toMatchObject({
    name: 'Saved Shield Caller',
    avatar: false,
    classId: 3,
    life: 56,
    reward: 14,
    speed: 0.5,
  });
  expect(saved.parts.at(-1).type).toBe(4032);
  await page.getByRole('button', { name: 'Back to main menu', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const local = page.getByRole('checkbox', { name: /My enemy tanks/ });
  await expect(local).toBeEnabled();
  await expect(local).not.toBeChecked();
  await local.check();
  await page.getByRole('dialog', { name: 'Choose your tanks' }).screenshot();
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Pause game', exact: true }).click();
  expect(errors).toEqual([]);
});
