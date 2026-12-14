import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test(`all20 bodies keep their motion and static base variants`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102/?look=classic');
  await page.getByLabel('Fixture').selectOption('body-motion');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-body-motion'))!);
  expect(proof.results).toHaveLength(20);
  for (const part of proof.results) {
    const hashes = new Set(part.frames.map((f: { hash: number }) => f.hash));
    if ([1005, 1105, 1205].includes(part.id)) expect(hashes.size).toBe(1);
    else expect(hashes.size, String(part.id)).toBeGreaterThan(1);
  }
  for (const ratio of proof.opacity) expect(ratio).toBeCloseTo(0.5, 1);
  const png = await page
    .locator('#stage canvas')
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  writeFileSync(`test-results/body-motion.png`, Buffer.from(png.split(',')[1], 'base64'));
  expect(errors).toEqual([]);
});
