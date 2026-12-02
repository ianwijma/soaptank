import { expect, test } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { readCreatorDesign, dropPreview, saveCreator } from './helpers/creator';
const snapshot = readCreatorDesign;
test(`enemy defaults, panel suggestions and automatic versus manual saves keep their stored values`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  expect(await snapshot(page)).toMatchObject({ life: 20, reward: 20, speed: 2, parts: [] });
  await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
  await expect(page.getByLabel('Enemy life', { exact: true })).toHaveValue('0');
  await expect(page.getByLabel('Enemy reward', { exact: true })).toHaveValue('1');
  await expect(page.getByLabel('Enemy speed', { exact: true })).toHaveValue('3');
  expect(await snapshot(page)).toMatchObject({ life: 0, reward: 1, speed: 3, parts: [] });
  await page.getByLabel('Symmetric Mode').uncheck();
  await dropPreview(page, 0, 0);
  const design = await snapshot(page);
  expect(design.parts).toHaveLength(1);
  expect(design).toMatchObject({ classId: 1, life: 0 });
  // Save recalculates from the changed geometry even when the earlier panel readout is stale.
  await saveCreator(page);
  const saved = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem('soaptank.profile.v1.1') ?? '{"tanks":[]}').tanks,
    );
  await expect.poll(async () => (await saved()).length).toBe(1);
  expect((await saved())[0]).toMatchObject({ life: 1, reward: 1, speed: 3 });
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
  const suggested = page.getByRole('checkbox', { name: 'Use Suggested Settings', exact: true });
  await suggested.click();
  const dialog = page.getByRole('dialog', { name: 'Replace manual enemy statistics' });
  await expect(dialog).toHaveAttribute('data-confirm-frame', '12');
  await page.getByRole('button', { name: 'Yes, use suggested settings', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(suggested).toBeChecked();
  await suggested.uncheck();
  await page.getByLabel('Enemy life', { exact: true }).fill('333');
  await page.getByLabel('Enemy reward', { exact: true }).fill('77');
  await page.getByLabel('Enemy speed', { exact: true }).fill('2.75');
  await page.getByRole('button', { name: 'Tank statistics', exact: true }).click();
  await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
  await expect(page.getByLabel('Enemy life', { exact: true })).toHaveValue('333');
  await saveCreator(page);
  await expect.poll(async () => (await saved()).length).toBe(2);
  expect((await saved())[1]).toMatchObject({ life: 333, reward: 77, speed: 2.75 });
  expect(errors).toEqual([]);
});
