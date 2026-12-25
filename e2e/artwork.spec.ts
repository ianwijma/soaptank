import { expect, test } from '@playwright/test';
test(`bullet sizes, warm weapons and homing shoot-down use visible geometry`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('artwork');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-artwork'))!);
  expect(proof.sizes.slice(0, 3).map((item: { width: number }) => item.width)).toEqual([
    12, 30, 74.25,
  ]);
  expect(proof.intercept).toEqual({
    hit: true,
    seekerRemoved: true,
    shellAlive: true,
    outsideOldRadius: true,
  });
  expect(proof.palette.player.r).toBeGreaterThan(proof.palette.player.b + 80);
  expect(proof.palette.enemy.r).toBeGreaterThan(proof.palette.enemy.b + 80);
  // Editor previews share the untinted gold; hostile live mounts receive the tint.
  expect(Math.abs(proof.palette.player.g - proof.palette.enemy.g)).toBeLessThan(10);
  // Photoreal paints a live gun's accent in the side's colour (player blue, enemy pink), not in
  // the part art's gold or orange.
  const { player, enemy } = proof.livePalette;
  // The accent is a small part of a gun: 2001 has about 30 such pixels, 4001 about 100.
  expect(player.bluer, JSON.stringify(proof.livePalette)).toBeGreaterThan(15);
  expect(enemy.redder, JSON.stringify(proof.livePalette)).toBeGreaterThan(15);
  expect(player.bluer).toBeGreaterThan(player.redder * 4);
  expect(enemy.redder).toBeGreaterThan(enemy.bluer * 4);
  expect(proof.panels.map((p: { control: number }) => p.control)).toEqual([0, 0, 0, 0]);
  // Body fills are opaque.
  expect(proof.palette.bodyAlpha).toBe(255);
  // Sample blue fill, not its white rim.
  expect(proof.palette.bodyPixel[2]).toBeGreaterThan(proof.palette.bodyPixel[0]);
  expect(proof.panels).toHaveLength(4);
  expect(
    proof.panels.every((p: { ink: number; painted: number }) => p.ink > 100 && p.painted > 100),
    JSON.stringify(proof),
  ).toBe(true);
  const hash = await page.locator('#stage canvas').evaluate(async (element) => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    let hash = 2166136261;
    const canvas = element as HTMLCanvasElement;
    for (const byte of canvas.getContext('2d')!.getImageData(0, 0, 550, 450).data)
      hash = Math.imul(hash ^ byte, 16777619);
    return hash >>> 0;
  });
  expect(hash).toBe(proof.galleryHash);
  expect(errors).toEqual([]);
});
