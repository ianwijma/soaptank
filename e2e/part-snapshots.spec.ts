import { readCreatorDesign } from './helpers/creator';
import { waitForMainMenu } from './helpers/main-menu';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TankDesign, TankPart } from '../src/game/core/types';

const starter: TankDesign = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'))
  .avatar_defaults[0];
test(`creator derives body class despite a large mounted weapon`, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click({ timeout: 60000 });
  const bodies: TankPart[] = Array.from({ length: 4 }, (_, i) => ({
    ...starter.parts[0],
    key: `body-${i}`,
    type: 1004,
    x: i * 70 - 105,
    y: 0,
    scale: 1,
    radius: 28.75,
  }));
  const design: TankDesign = {
    ...starter,
    id: 'L10000001',
    name: 'Body class fixture',
    avatar: false,
    classId: 6,
    parts: [...bodies, { ...bodies[0], key: 'gun', type: 4013, x: 0, y: -80, scale: 3 }],
  };
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'body-class.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(design)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.creator-meters > div').first()).toContainText('Class 3');
  const exported = await readCreatorDesign(page);
  expect(exported.classId).toBe(3);
  expect(exported.parts).toHaveLength(5);
});
