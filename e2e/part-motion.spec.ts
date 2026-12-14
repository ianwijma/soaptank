import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test(`all31 referenced parts keep their moving timelines`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102/?look=classic');
  await page.getByLabel('Fixture').selectOption('part-motion');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-part-motion'))!);
  expect(proof.results).toHaveLength(31);
  for (const part of proof.results) {
    expect(
      new Set(part.frames.map((f: { hash: number }) => f.hash)).size,
      String(part.id),
    ).toBeGreaterThan(1);
  }
  for (const ratio of proof.opacity) expect(ratio).toBeCloseTo(0.5, 1);
  await page.locator('#stage canvas').screenshot();
  const png = await page
    .locator('#stage canvas')
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL('image/png'));
  writeFileSync(`test-results/part-motion-full.png`, Buffer.from(png.split(',')[1], 'base64'));
  expect(errors).toEqual([]);
});
