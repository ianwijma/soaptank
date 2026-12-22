import { expect, test } from '@playwright/test';
import { shieldTurretCaller } from '../tests/fixtures/shield-turret-caller';
import { waitForMainMenu } from './helpers/main-menu';
import { useDropLook } from './helpers/photoreal';
import { leaveEditor, readEditorParts, renameTank } from './helpers/journey/editor';

test(`valid Shield Turrets editor save enables the optional local-enemy caller`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await useDropLook(page);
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
  await expect(page.locator('.editor-screen')).toBeVisible();
  // The unit proof validates this exact layout and class: the editor holds it as it was imported.
  const parts = await readEditorParts(page);
  expect(parts).toEqual(shieldTurretCaller().parts);
  expect(parts.at(-1)!.type).toBe(4032);
  await renameTank(page, 'Saved Shield Caller');
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  // Its typed-in numbers (life 20, reward 5, speed 2) are replaced by the calculated ones; the
  // class is calculated from the numeric size of the bodies.
  // (The imported file took the first library id, decision 218; the saved copy is the second.)
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks.find(
      (tank: { id: string }) => tank.id === 'L10000002',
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
  await leaveEditor(page);
  await page.getByRole('button', { name: 'Back to main menu', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  const local = page.getByRole('checkbox', { name: /My enemy tanks/ });
  await expect(local).toBeEnabled();
  await expect(local).not.toBeChecked();
  await local.check();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Pause game', exact: true }).click();
  expect(errors).toEqual([]);
});
