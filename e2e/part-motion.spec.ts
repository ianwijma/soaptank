import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test(`all31 referenced parts keep their moving timelines`, async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('part-motion');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-part-motion'))!);
  writeFileSync(testInfo.outputPath('part-motion.json'), JSON.stringify(proof));
  expect(proof.results).toHaveLength(31);
  for (const part of proof.results) {
    expect(part.control, String(part.id)).toBe(true);
    const pictures = new Set(part.frames.map((f: { hash: number }) => f.hash)).size;
    // 4020: its bubbles move in the film's circles, but the live gun stands in for the art that
    // moves, so the photoreal picture holds still.
    if (part.id === 4020) {
      expect(part.circles, String(part.id)).toBeGreaterThan(1);
      expect(pictures, String(part.id)).toBe(1);
    } else expect(pictures, String(part.id)).toBeGreaterThan(1);
  }
  // The body fades by half. The weapon is a gun over its bubble, two layers which each fade by
  // half, so together they keep about three quarters of their paint.
  expect(proof.opacity[0]).toBeCloseTo(0.5, 1);
  expect(proof.opacity[1]).toBeCloseTo(0.75, 1);
  await page.locator('#stage canvas').screenshot();
  const png = await page
    .locator('#stage canvas')
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL('image/png'));
  writeFileSync(`test-results/part-motion-full.png`, Buffer.from(png.split(',')[1], 'base64'));
  expect(errors).toEqual([]);
});
