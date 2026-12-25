import { expect, test } from '@playwright/test';
test(`pause and Info retain one layer and share their transition frames`, async ({ page }) => {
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
    layer = page.locator('.pause-button-layer');
  await advance(100);
  await layer.evaluate((node) => node.setAttribute('data-retained-proof', 'original'));
  await page.locator('#stage').screenshot();
  const play = page.locator('[data-pause-piece="btnPlay_mc"]');
  await page.getByRole('button', { name: 'Tank info', exact: true }).click();
  const info = page.getByRole('dialog', { name: 'Tank information', exact: true });
  await expect(info).toBeVisible();
  const title = page.locator('[data-info-piece="Title_mc"]');
  expect(await title.evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).f)).toBe(
    -119.95,
  );
  await title.evaluate((node) => node.setAttribute('data-retained-info', 'original'));
  const portrait = page.locator('.tank-portrait canvas');
  await expect(portrait).toBeVisible();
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
  expect(Number(await play.evaluate((node) => getComputedStyle(node).opacity))).toBeCloseTo(
    0.4921875,
    5,
  );
  await expect(layer).toHaveAttribute('data-retained-proof', 'original');
  await expect(stage).toHaveAttribute('data-world-mode', 'paused');
  await expect(stage).toHaveAttribute('data-player-age', '0');
  await page.locator('#stage').screenshot();
  await advance(5);
  await advance(1);
  expect(Number(await play.evaluate((node) => getComputedStyle(node).opacity))).toBe(0);
  await advance(100);
  await info.focus();
  await page.keyboard.press('Tab');
  await expect(info.getByRole('button', { name: 'BACK', exact: true })).toBeFocused();
  await info.getByRole('button', { name: 'BACK', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await advance(5);
  expect(Number(await play.evaluate((node) => getComputedStyle(node).opacity))).toBeCloseTo(
    0.4765625,
    5,
  );
  await expect(page.locator('.tank-info-back')).toBeDisabled();
  await expect(layer).toHaveAttribute('data-retained-proof', 'original');
  await page.getByRole('dialog', { name: 'Paused', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'PLAY', exact: true })).toBeFocused();
  await advance(100);
  await expect(page.locator('.tank-info-screen')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.getByRole('button', { name: 'PLAY', exact: true })).toBeFocused();
  await expect(title).toHaveAttribute('data-retained-info', 'original');
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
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
  await page.getByRole('button', { name: 'Tank info', exact: true }).click();
  await advance(20);
  const pose = await title.getAttribute('style');
  await page.getByRole('dialog', { name: 'Tank information', exact: true }).focus();
  await page.keyboard.press('KeyP');
  await advance(5);
  await expect(title).toHaveAttribute('style', pose!);
  await advance(100);
  await expect(stage).toHaveAttribute('data-world-mode', 'playing');
  expect(errors).toEqual([]);
});
