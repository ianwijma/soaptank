import { waitForMainMenu } from './helpers/main-menu';
import { setStageScale } from './helpers/stage-scale';
import { readCreatorDesign } from './helpers/creator';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TankDesign, TankPart } from '../src/game/core/types';
const STARTER: TankDesign = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'))
  .avatar_defaults[0];
const part = (key: string, x: number, y: number, twin = ''): TankPart => ({
  key,
  type: 1001,
  x,
  y,
  twin,
  radius: 7,
  rotation: 0,
  scale: 1,
});
const seed: TankDesign = {
  ...STARTER,
  id: 'L10000001',
  name: 'Selection fixture',
  author: 'You',
  avatar: false,
  parts: [part('a', -40, -30, 'b'), part('b', -40, 30, 'a'), part('c', 35, -30), part('d', 90, 0)],
};
const snapshot = readCreatorDesign;
test(`creator: additive selection, marquee, mirrored group edits and undo`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click({ timeout: 60000 });
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'selection.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(seed)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const canvas = page.locator('.creator-workspace canvas');
  // Exact drag coordinates need an unscaled workspace; fitted pointer events lose precision.
  await setStageScale(page, 1);
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBe(350);
  const at = async (x: number, y: number) => {
    const bounds = (await canvas.boundingBox())!;
    return {
      x: bounds.x + ((x + 175) * bounds.width) / 350,
      y: bounds.y + ((y + 175) * bounds.height) / 350,
    };
  };
  const click = async (x: number, y: number) => {
    const p = await at(x, y);
    await page.mouse.click(p.x, p.y);
  };
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    const from = await at(x, y),
      to = await at(x + dx, y + dy);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  };
  await click(-40, -30);
  await expect(page.getByText('Selected parts (2)', { exact: true })).toBeVisible();
  await click(35, -30);
  await expect(page.getByText('Selected parts (3)', { exact: true })).toBeVisible();
  await drag(-40, -30, 10, -15);
  let saved = await snapshot(page);
  expect(saved.parts.map((p) => [p.key, p.x, p.y])).toEqual([
    ['a', -30, -45],
    ['b', -30, 45],
    ['c', 45, -45],
    ['d', 90, 0],
  ]);
  await click(130, 110);
  await drag(-60, -70, 125, 50);
  await expect(page.getByText('Selected parts (3)', { exact: true })).toBeVisible();
  await page.getByLabel('Part scale').fill('1.4');
  await page.getByLabel('Part rotation').fill('45');
  saved = await snapshot(page);
  expect(saved.parts.map((p) => [p.key, p.scale, p.rotation])).toEqual([
    ['a', 1.4, 45],
    ['b', 1.4, -45],
    ['c', 1.4, 45],
    ['d', 1, 0],
  ]);
  await page.getByRole('button', { name: 'To front', exact: true }).click();
  expect((await snapshot(page)).parts.map((p) => p.key)).toEqual(['d', 'a', 'b', 'c']);
  await page.getByRole('button', { name: 'Delete selected part', exact: true }).click();
  expect((await snapshot(page)).parts.map((p) => p.key)).toEqual(['d']);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await snapshot(page)).parts.map((p) => p.key)).toEqual(['d', 'a', 'b', 'c']);
  await page.getByLabel('Symmetric Mode').uncheck();
  await click(-30, -45);
  await expect(page.getByText('Selected parts (1)', { exact: true })).toBeVisible();
  await drag(-30, -45, 5, 6);
  saved = await snapshot(page);
  const moved = saved.parts.find((p) => p.key === 'a')!;
  expect(moved.x).toBeCloseTo(-25, 4);
  expect(moved.y).toBeCloseTo(-39, 4);
  expect(moved.twin).toBe('');
  expect(saved.parts.find((p) => p.key === 'b')).toMatchObject({ x: -30, y: 45, twin: '' });
  // Restore the pair, then merge it with one extra horizontal mouse move
  // after reaching the axis: snap candidates are checked before moving.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByLabel('Symmetric Mode').check();
  await click(-30, -45);
  const from = await at(-30, -45),
    axis = await at(-30, 0),
    merge = await at(-29, 0);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(axis.x, axis.y, { steps: 8 });
  await page.mouse.move(merge.x, merge.y);
  await page.mouse.up();
  saved = await snapshot(page);
  expect(saved.parts.map((p) => p.key)).toEqual(['d', 'a', 'c']);
  expect(saved.parts.find((p) => p.key === 'a')).toMatchObject({ y: 0, twin: '' });
  await expect(page.getByText('Selected parts (1)', { exact: true })).toBeVisible();
  await drag(-29, 0, 0, 25);
  saved = await snapshot(page);
  const owner = saved.parts.find((p) => p.key === 'a')!;
  const twin = saved.parts.find((p) => p.key === owner.twin)!;
  expect(owner.y).toBeGreaterThan(0);
  expect(twin.twin).toBe(owner.key);
  expect(twin.y).toBeCloseTo(-owner.y, 4);
  expect(twin.x).toBeCloseTo(owner.x, 4);
  expect(twin.rotation).toBe(-owner.rotation);
  expect(saved.parts.map((p) => p.key)).toEqual(['d', 'a', twin.key, 'c']);
  await expect(page.getByText('Selected parts (2)', { exact: true })).toBeVisible();
  await page.screenshot();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await snapshot(page)).parts.map((p) => p.key)).toEqual(['d', 'a', 'c']);
  await click(-29, 0);
  await page.mouse.move(merge.x, merge.y);
  await page.mouse.down();
  const canceled = await at(-29, 20);
  await page.mouse.move(canceled.x, canceled.y, { steps: 8 });
  await canvas.dispatchEvent('pointercancel', { pointerId: 1 });
  await page.mouse.up();
  const restored = await snapshot(page);
  expect(restored.parts.map((p) => p.key)).toEqual(['d', 'a', 'c']);
  expect(restored.parts.find((p) => p.key === 'a')).toMatchObject({ y: 0, twin: '' });
  await expect(page.getByText('Selected parts (1)', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
