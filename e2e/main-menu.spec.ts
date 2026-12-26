import { expect, test } from '@playwright/test';
test(`menu retains intro countdown, parent fades and 31-frame action guard`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('main-menu');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const menu = page.locator('.main-menu'),
    overlay = page.locator('.main-menu-overlay');
  await expect(menu).toHaveAttribute('data-menu-age', '0', { timeout: 60000 });
  const background = page.locator('.main-background canvas');
  const bitmap = () => background.evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
  await expect(background).toBeVisible();
  const proof = JSON.parse(
    (await page.locator('#stage').getAttribute('data-background-paint-proof'))!,
  );
  expect(proof.erased).toEqual(proof.baseline);
  expect(proof.edge[3]).toBe(255);
  expect(proof.twoLayers[3]).toBe(255);
  for (const channel of [0, 1, 2]) {
    expect(
      Math.abs(proof.edge[channel] - (255 + proof.edgeBaseline[channel]) / 2),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(proof.twoLayers[channel] - (3 * 255 + proof.baseline[channel]) / 4),
    ).toBeLessThanOrEqual(1);
  }
  const samples = await background.evaluate((canvas) => {
    const ctx = (canvas as HTMLCanvasElement).getContext('2d')!;
    return [0, 449].map((y) => [...ctx.getImageData(0, y, 1, 1).data]);
  });
  // The ends of the water's gradient at light 1 (`water-background.ts`), with its bloom and
  // vignette over them, as painted at the left edge's top and bottom.
  const endpoints = [
    [160, 210, 222, 255],
    [100, 178, 205, 255],
  ];
  // Browser interpolation rounds channels.
  for (const [i, sample] of samples.entries())
    for (const [c, channel] of sample.entries())
      expect(Math.abs(channel - endpoints[i][c])).toBeLessThanOrEqual(1);
  const initialBackground = await bitmap();
  const advance = async (count: number) => {
    await page.getByRole('button', { name: `Menu advance ${count} frames`, exact: true }).click();
  };
  await expect(menu).toHaveAttribute('data-menu-parked', 'true');
  await page.locator('#stage').screenshot();
  const controls = page.locator('.main-menu-controls'),
    title = page.locator('.foam-title');
  const titleAlpha = async () => Number(await title.evaluate((node) => node.style.opacity));
  // By keyboard: the fixture's stage is not the window the foam is laid out in.
  const openSettings = () =>
    page.getByRole('button', { name: 'Settings', exact: true }).press('Enter');
  await advance(95);
  expect(await bitmap()).not.toBe(initialBackground);
  await expect(menu).toHaveAttribute('data-menu-parked', 'true');
  await expect(controls).toHaveCSS('opacity', '1');
  await advance(1);
  await expect(menu).toHaveAttribute('data-menu-parked', 'false');
  await openSettings();
  await expect(overlay).toHaveAttribute('disabled', '');
  const scrim = overlay.locator('.modal-scrim');
  await expect(scrim).toHaveCSS('backdrop-filter', 'none');
  await expect(scrim).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // A forced click on DONE is ignored while the overlay is disabled.
  await page.locator('.settings-screen [aria-label="DONE"]').click({ force: true });
  await expect(overlay.locator('.settings-screen')).toBeVisible();
  await advance(20);
  expect(await titleAlpha()).toBeLessThan(0.05);
  await advance(5);
  await advance(5);
  await expect(menu).toHaveAttribute('data-menu-busy', 'true');
  await expect(menu).toHaveAttribute('data-menu-parked', 'false');
  await advance(1);
  await expect(menu).toHaveAttribute('data-menu-busy', 'false');
  await expect(menu).toHaveAttribute('data-menu-parked', 'true');
  await expect(overlay).not.toHaveAttribute('disabled', '');
  await expect(overlay.getByRole('dialog')).toBeFocused();
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  await advance(1);
  await expect(menu).toHaveAttribute('data-menu-parked', 'false');
  await advance(20);
  await advance(5);
  expect(await titleAlpha()).toBeGreaterThanOrEqual(1);
  await page.locator('#stage').screenshot();
  await advance(100);
  await openSettings();
  await advance(20);
  await advance(5);
  await advance(5);
  await advance(1);
  const efficiency = page.getByRole('group', {
    name: 'Efficiency Mode (Slow Computers)',
    exact: true,
  });
  await efficiency.getByRole('radio', { name: 'On', exact: true }).check();
  const frozenBackground = await bitmap();
  await advance(100);
  expect(await bitmap()).toBe(frozenBackground);
  await efficiency.getByRole('radio', { name: 'Off', exact: true }).check();
  await advance(20);
  expect(await bitmap()).not.toBe(frozenBackground);
  expect(errors).toEqual([]);
});
