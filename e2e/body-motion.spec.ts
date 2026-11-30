import { waitForMainMenu } from './helpers/main-menu';
import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { dropPreview } from './helpers/creator';
test(`all20 bodies keep their motion and static base variants`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:3102');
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

test('creator body previews and placed clusters stay animated', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator' }).click();
  await page.getByLabel('Symmetric Mode').uncheck();
  const preview = page.locator('.creator-part-preview canvas');
  const hash = (selector: string) =>
    page.locator(selector).evaluate((element) => {
      const c = element as HTMLCanvasElement;
      let h = 2166136261;
      for (const v of c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data)
        h = Math.imul(h ^ v, 16777619);
      return h >>> 0;
    });
  for (const name of [
    'Small Bubble',
    'Wiggle Cluster',
    'Air Bladder Cluster',
    'Tentacle Cluster',
    'Smooth Tentacle',
    'Sliding Cluster',
  ]) {
    await page.getByRole('button', { name: `Place ${name}`, exact: true }).click();
    await expect(preview).toBeVisible();
    const first = await hash('.creator-part-preview canvas');
    await expect.poll(() => hash('.creator-part-preview canvas')).not.toBe(first);
    if (name === 'Small Bubble' || name === 'Sliding Cluster')
      await dropPreview(page, name === 'Small Bubble' ? -35 : 25, -10);
  }
  const placed = await hash('.creator-workspace canvas');
  await expect.poll(() => hash('.creator-workspace canvas')).not.toBe(placed);
});
