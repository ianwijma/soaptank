import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';

test(`retained actor mounts keep clock, paint, contact and identity through cache/removal`, async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('actor-artwork');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-actor-artwork'))!);
  writeFileSync(testInfo.outputPath('retained-actor-artwork.json'), JSON.stringify(proof, null, 2));
  await page.locator('#stage > canvas').screenshot();
  for (const key of [
    'cached',
    'restored',
    'removedMount',
    'mountedRetained',
    'stableReads',
    'noRun',
  ])
    expect(proof[key], key).toBe(true);
  expect(proof.panels.map((panel: { artAge: number }) => panel.artAge)).toEqual([
    0, 149, 199, 399, 439, 440,
  ]);
  expect(proof.panels.map((panel: { frames: number[] }) => panel.frames[0])).toEqual([
    1, 2, 3, 7, 47, 48,
  ]);
  expect(proof.rotorFrames).toEqual([1, 1, 1, 1, 1, 1]);
  expect(new Set(proof.childFrames).size).toBeGreaterThan(2); // Finite advancement, not equality to an independent RNG.
  expect(proof.empty).toBe(0);
  for (const panel of proof.panels) expect(panel.again, panel.label).toBe(panel.hash);
  expect(proof.panels.every((panel: { ink: number }) => panel.ink > 50)).toBe(true);
  expect(proof.panels[2].hash).not.toBe(proof.panels[0].hash);
  expect(proof.panels[2].changedContact).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
