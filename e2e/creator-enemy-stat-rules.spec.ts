import { expect, test } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { readCreatorDesign, dropPreview, saveCreator } from './helpers/creator';
const snapshot = readCreatorDesign;
test(`enemy defaults and every save keep the calculated stored values`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  // An empty build: the calculated numbers of no bubbles.
  expect(await snapshot(page)).toMatchObject({ life: 1, reward: 1, speed: 2.8, parts: [] });
  await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
  const value = (label: string) =>
    page.getByLabel(label, { exact: true }).locator('.sr-only').textContent();
  expect([
    await value('Enemy life'),
    await value('Enemy reward'),
    await value('Enemy speed'),
  ]).toEqual(['1', '1', '2.8']);
  await page.getByLabel('Symmetric Mode').uncheck();
  await dropPreview(page, 0, 0);
  const design = await snapshot(page);
  expect(design.parts).toHaveLength(1);
  expect(design).toMatchObject({ classId: 1, life: 1, reward: 1, speed: 2.8 });
  // The save carries the numbers of the build as it is, with the panel closed.
  await saveCreator(page);
  const tanks = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem('soaptank.profile.v1') ?? '{"tanks":[]}').tanks,
    );
  await expect.poll(async () => (await tanks()).length).toBe(1);
  expect((await tanks())[0]).toMatchObject({ life: 1, reward: 1, speed: 2.8 });
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  // Add a second body and save without opening the panel: the new build's numbers are stored.
  await page.getByLabel('Symmetric Mode').uncheck();
  await dropPreview(page, 30, 0);
  const grown = await snapshot(page);
  expect(grown.parts).toHaveLength(2);
  await saveCreator(page);
  await expect.poll(async () => (await tanks()).length).toBe(2);
  expect((await tanks())[1]).toMatchObject({
    classId: grown.classId,
    life: grown.life,
    reward: grown.reward,
    speed: grown.speed,
  });
  expect(errors).toEqual([]);
});
