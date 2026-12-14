import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const layouts = {
  ...JSON.parse(readFileSync(resolve('src/game/data/part-geometry.json'), 'utf8')),
  ...JSON.parse(readFileSync(resolve('src/game/data/part-geometry-tier7.json'), 'utf8')),
} as Record<number, { bounds: { x: number; y: number; width: number; height: number } }>;

test(`gun and behavior silhouettes preserve catalog layouts and visible contact`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/?look=classic');
  await page.getByLabel('Fixture').selectOption('parts');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-parts'))!);
  await test.info().attach('catalog-silhouette-comparison', {
    body: JSON.stringify(proof),
    contentType: 'application/json',
  });
  expect(proof.samples).toHaveLength(80);
  for (const sample of proof.samples) {
    expect(sample.painted, String(sample.id)).toBeGreaterThan(40);
    expect(sample.contactRatio, String(sample.id)).toBeGreaterThan(0.98);
    // Part 2013 shares the layout of 5003.
    const stored = layouts[sample.id === 2013 ? 5003 : sample.id].bounds;
    for (const key of ['x', 'y', 'width', 'height'] as const)
      expect(sample.drawn[key], `${sample.id} ${key}`).toBeCloseTo(stored[key], 4);
  }
  const behaviors = proof.samples.filter((s: { id: number }) => s.id >= 6001 && s.id <= 6005);
  expect(behaviors.map((s: { bubbles: number }) => s.bubbles)).toEqual([7, 5, 2, 5, 6]);
  expect(new Set(behaviors.map((s: { hash: number }) => s.hash)).size).toBe(5);
  await expect(page.locator('#stage canvas')).toBeVisible();
  expect(errors).toEqual([]);
});
