import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
test(`mounted Massive charges animate and share contact geometry`, async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('mounted-art');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-mounted-art'))!);
  writeFileSync(testInfo.outputPath('mounted-art.json'), JSON.stringify(proof));
  await page.locator('#stage canvas').screenshot({ path: testInfo.outputPath('mounted-art.png') });
  expect(proof).toMatchObject({ firstPlayAge: 2, cloneFrame: 1, age: 0, artAge: 42 });
  expect(proof.panels.map((p: { frames: number[] }) => p.frames)).toEqual([
    [1, 1],
    [9, 1],
    [15, 7],
    [1, 20],
    [1, 27],
    [7, 1],
  ]);
  expect(proof.panels[1].extraContact).toBeGreaterThan(10);
  expect(proof.panels[4].extraContact).toBe(0);
  for (const panel of proof.panels) expect(panel.again, panel.label).toBe(panel.hash);
  // Photoreal draws the gun model and no charge art, so there are no pink charge pixels to count.
  // What the picture does have: it changes with the charge and is the idle one again once empty.
  for (const i of [1, 2, 3, 5]) expect(proof.panels[i].hash).not.toBe(proof.panels[0].hash);
  expect(proof.panels[4].hash).toBe(proof.panels[0].hash);
  expect(proof.panels[1].hash).not.toBe(proof.panels[2].hash);
  expect(errors).toEqual([]);
});
