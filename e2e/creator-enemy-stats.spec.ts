import { test, expect, type Page } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { readCreatorDesign, dropPreview, saveCreator } from './helpers/creator';
const snapshot = readCreatorDesign;
async function confirmationPixel(page: Page) {
  const png = await page.locator('.creator').screenshot();
  return page.evaluate(
    async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      // Inside the No button's cutout, clear of its text and border.
      const scale = image.width / 550;
      return [...context.getImageData(Math.floor(333 * scale), Math.floor(149 * scale), 1, 1).data];
    },
    `data:image/png;base64,${png.toString('base64')}`,
  );
}
test(`enemy info keeps its defaults, quadratic sliders, confirmation and manual save`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  expect(await snapshot(page)).toMatchObject({ life: 20, reward: 20, speed: 2, parts: [] });
  await expect(page.locator('.creator-inspector')).toHaveCount(0);
  await page.getByLabel('Symmetric Mode').uncheck();
  await dropPreview(page, 0, 0);
  const tab = page.getByRole('button', { name: 'Enemy Info', exact: true }),
    tabPaint = await tab.innerHTML();
  await tab.dispatchEvent('pointerdown', { button: 2, pointerType: 'mouse' });
  expect(await tab.innerHTML()).toBe(tabPaint);
  await tab.click();
  const life = page.getByRole('textbox', { name: 'Enemy life', exact: true }),
    reward = page.getByRole('textbox', { name: 'Enemy reward', exact: true }),
    speed = page.getByRole('textbox', { name: 'Enemy speed', exact: true }),
    suggested = page.getByRole('checkbox', { name: 'Use Suggested Settings' });
  const root = (await page.locator('.creator').boundingBox())!,
    panel = (await page
      .getByRole('region', { name: 'Enemy statistics', exact: true })
      .boundingBox())!,
    text = (await life.boundingBox())!,
    cssScale = root.width / 550;
  expect((panel.x - root.x) / cssScale).toBeCloseTo(392, 1);
  expect((panel.y - root.y) / cssScale).toBeCloseTo(5, 1);
  expect(panel.width / cssScale).toBeCloseTo(154, 1);
  expect((text.x - root.x) / cssScale).toBeCloseTo(469, 1);
  await expect(suggested).toBeChecked();
  await expect(life).toHaveValue('1');
  await expect(speed).toHaveValue('3');
  await expect(life).toHaveAttribute('readonly', '');
  await suggested.uncheck();
  await life.fill('1');
  await reward.fill('125');
  await speed.fill('2.');
  await expect(speed).toHaveValue('2.');
  expect((await snapshot(page)).speed).toBe(3);
  await speed.fill('2.75');
  await expect(speed).toHaveValue('2.75');
  const range = page.getByLabel('Enemy life slider'),
    r = (await range.boundingBox())!,
    scale = r.width / 138;
  await page.mouse.click(r.x + (69 + 50) * scale, r.y + (12 + 2.25) * scale);
  await expect(life).toHaveValue('1');
  await page.mouse.move(r.x + (69 - 55) * scale, r.y + (12 + 2.25) * scale);
  await page.mouse.down();
  await page.mouse.move(r.x + 69 * scale, r.y + (12 + 2.25) * scale, { steps: 8 });
  await page.mouse.up();
  await expect(life).toHaveValue('250');
  await life.fill('9999');
  await expect(life).toHaveValue('1000');
  const workspace = page.locator('.creator-workspace canvas'),
    enemyInfo = page.getByRole('region', { name: 'Enemy statistics', exact: true });
  await workspace.dispatchEvent('pointerdown', { button: 2, pointerType: 'mouse' });
  await expect(enemyInfo).toBeVisible();
  await workspace.click({ position: { x: 10, y: 10 } });
  await expect(enemyInfo).toHaveCount(0);
  await tab.click();
  await expect(life).toHaveValue('1000');
  await expect(reward).toHaveValue('125');
  await expect(speed).toHaveValue('2.75');
  await reward.fill('oops');
  await expect(reward).toHaveValue('1');
  const underneath = await confirmationPixel(page);
  await suggested.click();
  const dialog = page.getByRole('dialog', { name: 'Replace manual enemy statistics' });
  await expect(dialog).toHaveAttribute('data-confirm-frame', '12');
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0);
  await expect(dialog.locator('[data-creator-field]')).toHaveCount(3);
  const normal = await confirmationPixel(page);
  for (let i = 0; i < 3; i++)
    expect(Math.abs(normal[i] - (153 + underneath[i] * (1 - 153 / 255)))).toBeLessThanOrEqual(2);
  await page.getByRole('button', { name: 'No, keep manual settings' }).hover();
  const rollover = await confirmationPixel(page);
  for (let i = 0; i < 3; i++)
    expect(Math.abs(rollover[i] - (57 + underneath[i] * (1 - 57 / 255)))).toBeLessThanOrEqual(2);
  await page.locator('.creator').screenshot();
  await page.getByRole('button', { name: 'No, keep manual settings' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0);
  await expect(suggested).not.toBeChecked();
  await expect(life).toHaveValue('1000');
  await suggested.click();
  await expect(dialog).toHaveAttribute('data-confirm-frame', '12');
  await page.getByRole('button', { name: 'Yes, use suggested settings' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(suggested).toBeChecked();
  await expect(life).toHaveValue('1');
  await page.getByRole('button', { name: 'Tank statistics', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Enemy Info', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
  await suggested.uncheck();
  await life.fill('333');
  await reward.fill('77');
  await speed.fill('2.75');
  await page.locator('.creator').screenshot();
  await saveCreator(page);
  const read = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem('soaptank.profile.v1.1') ?? '{"tanks":[]}').tanks,
    );
  await expect.poll(async () => (await read()).length).toBe(1);
  expect((await read())[0]).toMatchObject({ life: 333, reward: 77, speed: 2.75 });
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
  await expect(suggested).not.toBeChecked();
  await expect(life).toHaveValue('333');
  // Re-enable suggestions, add another body after leaving the panel, and save without reopening it.
  await suggested.click();
  await expect(dialog).toHaveAttribute('data-confirm-frame', '12');
  await page.getByRole('button', { name: 'Yes, use suggested settings' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Tank statistics', exact: true }).click();
  await dropPreview(page, 30, 0);
  const design = await snapshot(page);
  expect(design.life).toBe(1);
  await saveCreator(page);
  await expect.poll(async () => (await read()).length).toBe(2);
  expect((await read())[1]).toMatchObject({
    life: Math.round(design.parts.length / 2) * design.classId,
    reward: 1,
    speed: 3,
  });
  expect(errors).toEqual([]);
});

test('early confirmation response resumes opening and keeps the frame12 stop', async ({ page }) => {
  await page.clock.install({ time: new Date('2024-12-10T08:00:00') });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
  await page.clock.pauseAt(new Date('2024-12-10T10:00:00'));
  const suggested = page.getByRole('checkbox', { name: 'Use Suggested Settings' }),
    dialog = page.getByRole('dialog', { name: 'Replace manual enemy statistics' }),
    no = page.getByRole('button', { name: 'No, keep manual settings' });
  await suggested.uncheck();
  await suggested.click();
  await expect(dialog).toHaveAttribute('data-confirm-frame', '2');
  await expect(no).toBeEnabled();
  await no.click();
  await page.clock.runFor(1000);
  await expect(dialog).toHaveAttribute('data-confirm-frame', '12');
  await expect(no).toBeDisabled();
  await expect(suggested).not.toBeChecked();
  await page.getByRole('button', { name: 'Tank statistics', exact: true }).click();
  await page.getByRole('button', { name: 'Enemy Info', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});
