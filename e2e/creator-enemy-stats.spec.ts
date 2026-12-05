import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { waitForMainMenu } from './helpers/main-menu';
import { readCreatorDesign, dropPreview, saveCreator } from './helpers/creator';
const snapshot = readCreatorDesign;
const starter: TankDesign = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'))
  .avatar_defaults[0];

/** The three plain numbers of the enemy panel, as text. */
async function panel(page: Page) {
  const read = (label: string) =>
    page.getByLabel(label, { exact: true }).locator('.sr-only').textContent();
  return [await read('Enemy life'), await read('Enemy reward'), await read('Enemy speed')];
}
const stored = (page: Page) =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem('soaptank.profile.v1') ?? '{"tanks":[]}').tanks,
  );
async function openEnemyCreator(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
}

test(`enemy info shows calculated numbers, nothing to type or drag, and saves them`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openEnemyCreator(page);
  // A new tank starts from the numbers of an empty build.
  expect(await snapshot(page)).toMatchObject({ life: 1, reward: 1, speed: 2.8, parts: [] });
  await expect(page.locator('.creator-inspector')).toHaveCount(0);
  await page.getByLabel('Symmetric Mode').uncheck();
  await dropPreview(page, 0, 0);
  await dropPreview(page, 34, 0);
  await dropPreview(page, -30, 22);
  const tab = page.getByRole('button', { name: 'Enemy Info', exact: true }),
    tabPaint = await tab.innerHTML();
  await tab.dispatchEvent('pointerdown', { button: 2, pointerType: 'mouse' });
  expect(await tab.innerHTML()).toBe(tabPaint);
  await tab.click();
  // The panel sits where it did, and its numbers are the calculated ones.
  const root = (await page.locator('.creator').boundingBox())!,
    region = page.getByRole('region', { name: 'Enemy statistics', exact: true }),
    box = (await region.boundingBox())!,
    value = (await page
      .getByLabel('Enemy life', { exact: true })
      .locator('.creator-text-field')
      .boundingBox())!,
    cssScale = root.width / 550;
  expect((box.x - root.x) / cssScale).toBeCloseTo(392, 1);
  expect((box.y - root.y) / cssScale).toBeCloseTo(5, 1);
  expect(box.width / cssScale).toBeCloseTo(154, 1);
  expect((value.x - root.x) / cssScale).toBeCloseTo(469, 1);
  expect(await panel(page)).toEqual(['2', '1', '2.8']);
  expect(await snapshot(page)).toMatchObject({ classId: 1, life: 2, reward: 1, speed: 2.8 });
  // Nothing in the panel can be typed, dragged or switched.
  await expect(region.getByRole('textbox')).toHaveCount(0);
  await expect(region.getByRole('slider')).toHaveCount(0);
  await expect(region.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Replace manual enemy statistics' })).toHaveCount(
    0,
  );
  // A click on the design area closes the panel; reopening shows the same numbers.
  const workspace = page.locator('.creator-workspace canvas');
  await workspace.dispatchEvent('pointerdown', { button: 2, pointerType: 'mouse' });
  await expect(region).toBeVisible();
  await workspace.click({ position: { x: 10, y: 10 } });
  await expect(region).toHaveCount(0);
  await tab.click();
  expect(await panel(page)).toEqual(['2', '1', '2.8']);
  await page.getByRole('button', { name: 'Tank statistics', exact: true }).click();
  await expect(tab).toBeVisible();
  await saveCreator(page);
  await expect.poll(async () => (await stored(page)).length).toBe(1);
  expect((await stored(page))[0]).toMatchObject({
    classId: 1,
    life: 2,
    reward: 1,
    speed: 2.8,
    difficulty: 0,
  });
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await tab.click();
  expect(await panel(page)).toEqual(['2', '1', '2.8']);
  expect(errors).toEqual([]);
});

test(`a design saved with typed-in numbers opens and saves with the calculated ones`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click({ timeout: 60000 });
  const bodies = Array.from({ length: 3 }, (_, i) => ({
    ...starter.parts[0],
    key: `body-${i}`,
    type: 1001,
    x: [0, 34, -30][i],
    y: [0, 0, 22][i],
    scale: 1,
    radius: 7,
  }));
  const design: TankDesign = {
    ...starter,
    id: 'L10000001',
    name: 'Typed in',
    avatar: false,
    classId: 5,
    life: 999,
    reward: 499,
    speed: 3.9,
    difficulty: 40,
    parts: bodies,
  };
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'typed-in.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(design)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.creator-meters > div').first()).toContainText('Class 1');
  expect(await snapshot(page)).toMatchObject({ classId: 1, life: 2, reward: 1, speed: 2.8 });
  await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
  expect(await panel(page)).toEqual(['2', '1', '2.8']);
  await page.getByRole('button', { name: 'Tank statistics', exact: true }).click();
  await saveCreator(page, { name: 'Calculated copy' });
  await expect
    .poll(async () => (await stored(page)).find((t: TankDesign) => t.name === 'Calculated copy'))
    .toMatchObject({ classId: 1, life: 2, reward: 1, speed: 2.8, difficulty: 0 });
  expect(errors).toEqual([]);
});

test(`placing and removing a part changes the three numbers and the class bar`, async ({
  page,
}) => {
  await openEnemyCreator(page);
  await page.getByLabel('Symmetric Mode').uncheck();
  const bar = page.locator('.creator-meters > div').first();
  // Using the design area closes the panel, so it is opened again to read it after each change.
  const read = async () => {
    await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
    return panel(page);
  };
  const click = async (x: number, y: number) => {
    const canvas = (await page.locator('.creator-workspace canvas').boundingBox())!;
    await page.mouse.click(
      canvas.x + ((x + 175) * canvas.width) / 350,
      canvas.y + ((y + 175) * canvas.height) / 350,
    );
  };
  const remove = async (x: number, y: number) => {
    await click(x, y);
    await page.getByRole('button', { name: 'Delete selected part', exact: true }).click();
  };
  // The panel and the class bar agree with the design the creator would save. That these are
  // `tankStats` of the build is pinned by tests/creator-calculated-stats.test.ts.
  const calculated = async () => {
    const d = await snapshot(page);
    return { numbers: [String(d.life), String(d.reward), String(d.speed)], tier: d.classId };
  };
  expect(await read()).toEqual(['1', '1', '2.8']);
  await expect(bar).toContainText('Class 1');
  await expect(bar).toContainText('Next class: +3466');
  // An enemy tank is never usable by the player.
  await expect(page.locator('.creator-meters')).not.toContainText('Usable');

  await page.getByRole('button', { name: 'Place Huge Base Bubble', exact: true }).click();
  await dropPreview(page, 0, 0);
  expect(await read()).toEqual(['1', '1', '0.9']);
  await expect(bar).toContainText('Class 2');
  await expect(bar).toContainText(/Next class: \+\d+/);

  await page.getByRole('button', { name: 'Place Huge Bubble', exact: true }).click();
  await dropPreview(page, 40, 0);
  const two = await calculated();
  expect((await snapshot(page)).parts).toHaveLength(2);
  expect(await read()).toEqual(two.numbers);
  expect(two.numbers).not.toEqual(['1', '1', '0.9']);
  await expect(bar).toContainText(`Class ${two.tier}`);

  await remove(40, 0);
  expect((await snapshot(page)).parts).toHaveLength(1);
  expect(await read()).toEqual(['1', '1', '0.9']);
  await expect(bar).toContainText('Class 2');

  await remove(0, 0);
  expect((await snapshot(page)).parts).toHaveLength(0);
  expect(await read()).toEqual(['1', '1', '2.8']);
  await expect(bar).toContainText('Class 1');
});
