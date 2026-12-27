import { expect, test } from '@playwright/test';
import { myTank } from './helpers/my-tank';
test(`pause and "My tank" share one dialog and their transition frames`, async ({ page }) => {
  // Software-rendered CI recorded 16s presentation/action waits per visit.
  // Keep the complete two-visit pointer/focus proof within one test budget.
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('pause-flow');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const advance = async (count: number) =>
    page
      .getByRole('button', { name: `Advance${count} frames`, exact: true })
      .dispatchEvent('click');
  const stage = page.locator('#stage'),
    paused = page.getByRole('dialog', { name: 'Paused', exact: true }),
    resume = page.getByRole('button', { name: 'Resume', exact: true }),
    open = page.getByRole('button', { name: 'My tank', exact: true }),
    menu = page.locator('.pause-menu'),
    fade = page.locator('.pause-info > *'),
    info = myTank(page);
  const opacity = async (part: typeof menu) =>
    Number(await part.evaluate((node) => getComputedStyle(node).opacity));
  await advance(100);
  await paused.evaluate((node) => node.setAttribute('data-retained-proof', 'original'));
  await stage.screenshot();
  await open.click();
  await expect(info).toBeVisible();
  await expect(info).toHaveAttribute('data-retained-proof', 'original');
  expect(await opacity(fade)).toBe(0);
  const portrait = page.locator('.tank-portrait canvas');
  // The picture maker loads its own files: compare only once the portrait is this tank's picture.
  await expect(portrait).toHaveAttribute('data-picture', 'ready', { timeout: 30000 });
  const painted = () => portrait.evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const before = await painted();
  // Control: time passes and the same state is drawn again, and the picture is the same.
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Redraw', exact: true }).dispatchEvent('click');
  expect(await painted()).toBe(before);
  await advance(5);
  expect(await painted()).not.toBe(before);
  // One goes as the other comes.
  expect(await opacity(menu)).toBeCloseTo(0.4921875, 5);
  expect(await opacity(fade)).toBeCloseTo(0.48828125, 5);
  await expect(stage).toHaveAttribute('data-world-mode', 'paused');
  await expect(stage).toHaveAttribute('data-player-age', '0');
  await stage.screenshot();
  await advance(5);
  await advance(1);
  expect(await opacity(menu)).toBe(0);
  expect(await opacity(fade)).toBe(1);
  await info.focus();
  await page.keyboard.press('Tab');
  const back = info.getByRole('button', { name: 'BACK', exact: true });
  await expect(back).toBeFocused();
  await back.click();
  await expect(paused).toBeVisible();
  await advance(5);
  expect(await opacity(menu)).toBeCloseTo(0.4765625, 5);
  // On its way out it takes no presses, and the keys are the menu's again.
  await expect(page.locator('.my-tank')).toHaveAttribute('inert', '');
  await paused.focus();
  await page.keyboard.press('Tab');
  await expect(resume).toBeFocused();
  await advance(100);
  await expect(page.locator('.my-tank')).toHaveCount(0);
  await expect(resume).toBeFocused();
  await resume.click();
  await advance(20);
  await expect(stage).toHaveAttribute('data-world-mode', 'paused');
  await advance(20);
  await expect(stage).toHaveAttribute('data-world-mode', 'paused');
  await advance(1);
  await expect(stage).toHaveAttribute('data-world-mode', 'playing');
  await expect(stage).toHaveAttribute('data-player-age', '0');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await advance(1);
  await expect(stage).toHaveAttribute('data-player-age', '1');
  await page.getByRole('button', { name: 'Pause again', exact: true }).click();
  await advance(100);
  await open.click();
  await advance(20);
  // The pause key resumes from here at once: the menu does not come back on the way.
  await info.focus();
  await page.keyboard.press('KeyP');
  await advance(5);
  expect(await opacity(menu)).toBe(0);
  await advance(100);
  await expect(stage).toHaveAttribute('data-world-mode', 'playing');
  expect(errors).toEqual([]);
});
