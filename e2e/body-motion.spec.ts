import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test(`all20 bodies keep their motion and static base variants`, async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('body-motion');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-body-motion'))!);
  writeFileSync(testInfo.outputPath('body-motion.json'), JSON.stringify(proof));
  expect(proof.results).toHaveLength(20);
  for (const part of proof.results) {
    expect(part.control, String(part.id)).toBe(true);
    const hashes = new Set(part.frames.map((f: { hash: number }) => f.hash));
    if ([1005, 1105, 1205].includes(part.id)) expect(hashes.size).toBe(1);
    else expect(hashes.size, String(part.id)).toBeGreaterThan(1);
  }
  // The body fades by half. The weapon is a gun over its bubble, two layers which each fade by
  // half, so together they keep about three quarters of their paint.
  expect(proof.opacity[0]).toBeCloseTo(0.5, 1);
  expect(proof.opacity[1]).toBeCloseTo(0.75, 1);
  const png = await page
    .locator('#stage canvas')
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  writeFileSync(`test-results/body-motion.png`, Buffer.from(png.split(',')[1], 'base64'));
  expect(errors).toEqual([]);
});
