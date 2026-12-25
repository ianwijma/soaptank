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
  // Both guns stay where they are at rest, whatever the charge of either is (it adds bubbles to the
  // part's art, one of them bigger than the gun's own). Photoreal does not show the charge yet
  // (decision 298): its picture gets its own check.
  const [left, right] = proof.panels[0].guns;
  for (const [x0, y0, x1, y1] of [left, right]) {
    expect(x1 - x0).toBeGreaterThan(100);
    expect(y1 - y0).toBeGreaterThan(50);
  }
  for (const panel of proof.panels)
    panel.guns.flat().forEach((edge: number, i: number) => {
      // Half pixels: the art moves the gun's bubble by a tenth of a pixel, so one step at most.
      expect(Math.abs(edge - [...left, ...right][i]), `${panel.label} ${i}`).toBeLessThanOrEqual(1);
    });
  expect(errors).toEqual([]);
});
