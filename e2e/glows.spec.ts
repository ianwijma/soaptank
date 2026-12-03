import { expect, test } from '@playwright/test';
test(`glow filters match byte-image composition and apply tint after filtering`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102');
  await page.getByLabel('Fixture').selectOption('glows');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const proof = JSON.parse((await status.getAttribute('data-glows'))!);
  expect(proof.variants).toBe(0);
  expect(proof.results).toHaveLength(13);
  for (const item of proof.results) {
    expect(item.maxDelta, JSON.stringify(item)).toBeLessThanOrEqual(4);
    expect(item.meanDelta, JSON.stringify(item)).toBeLessThan(0.2);
  }
  for (const item of proof.cache)
    expect(
      Math.abs(item.alpha - (item.cached ? 128 : 192)),
      JSON.stringify(item),
    ).toBeLessThanOrEqual(2);
  // The glow keeps its size in stage pixels at resolution 1, 2 and 2.5. One texture pixel at 2.5 is
  // 0.4 stage pixels and the kernel steps in whole texture pixels, so allow 0.75 stage pixels.
  const [base, ...scaled] = proof.scaleResults;
  expect(base.resolution).toBe(1);
  expect(base.extents).toEqual([3, 5]);
  expect(scaled.map((item: { resolution: number }) => item.resolution)).toEqual([2, 2.5]);
  for (const item of scaled)
    item.extents.forEach((extent: number, i: number) =>
      expect(Math.abs(extent - base.extents[i]), JSON.stringify(item)).toBeLessThanOrEqual(0.75),
    );
  // A filtered symbol at resolution 2 is drawn from 2x pixels: 1-device-pixel stripes survive,
  // where a 1x intermediate would blur them into a 2x upscale.
  for (const item of proof.sharpness.filter((s: { resolution: number }) => s.resolution === 2))
    expect(item.fraction, JSON.stringify(item)).toBeGreaterThanOrEqual(0.9);
  const hash = await page.locator('#stage canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    let hash = 2166136261;
    for (const byte of canvas.getContext('2d')!.getImageData(0, 0, 550, 450).data)
      hash = Math.imul(hash ^ byte, 16777619);
    return hash >>> 0;
  });
  expect(hash).toBe(proof.galleryHash);
  expect(errors).toEqual([]);
});
