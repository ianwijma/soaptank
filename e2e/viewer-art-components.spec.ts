import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';

test(`viewer artwork components retain stage jobs, field transforms and button states`, async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Smooth Tentacle (2447) starts at round(random * 100); frame 1 has no ink.
  // Keep the visible-pose checks deterministic, then exercise the zero start below.
  await page.addInitScript(() => {
    Math.random = () => 0.25;
  });
  await page.goto('http://127.0.0.1:3102');
  await page.getByLabel('Fixture').selectOption('viewer-art-components');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const stage = page.locator('#stage'),
    components = page.locator('[data-viewer-components]'),
    size = page.getByLabel('Sized tank'),
    animation = page.getByLabel('Animated tank');
  await expect(stage).toHaveAttribute('data-viewer-subscriptions', '1');
  const pixels = (canvas: typeof size) =>
    canvas.evaluate((node) => {
      const c = node as HTMLCanvasElement,
        data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let left = c.width,
        right = -1,
        ink = 0,
        hash = 2166136261,
        alphaHash = 2166136261;
      for (let i = 0; i < data.length; i++) {
        hash = Math.imul(hash ^ data[i], 16777619);
        if (i % 4 === 3) alphaHash = Math.imul(alphaHash ^ data[i], 16777619);
        if (i % 4 === 3 && data[i] > 8) {
          const x = Math.floor(i / 4) % c.width;
          left = Math.min(left, x);
          right = Math.max(right, x);
          ink++;
        }
      }
      return {
        ink,
        hash: hash >>> 0,
        alphaHash: alphaHash >>> 0,
        width: Math.max(0, right - left + 1) / 2,
      };
    });
  await expect.poll(async () => (await pixels(size)).ink).toBeGreaterThan(0);
  const fitted = await pixels(size),
    first = await pixels(animation);
  expect(first.ink).toBeGreaterThan(0);
  expect(fitted.width).toBeLessThan(170);
  const initialImage = await animation.evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  await page.getByRole('button', { name: 'Redraw held frame', exact: true }).click();
  const delta = await animation.evaluate(async (node, url) => {
    const canvas = node as HTMLCanvasElement,
      before = document.createElement('canvas');
    before.width = canvas.width;
    before.height = canvas.height;
    const image = new Image();
    image.src = url;
    await image.decode();
    before.getContext('2d')!.drawImage(image, 0, 0);
    const a = before.getContext('2d')!.getImageData(0, 0, before.width, before.height).data,
      b = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0,
      max = 0,
      alpha = 0;
    for (let i = 0; i < a.length; i++)
      if (a[i] !== b[i]) {
        count++;
        max = Math.max(max, Math.abs(a[i] - b[i]));
        if (i % 4 === 3) alpha = Math.max(alpha, Math.abs(a[i] - b[i]));
      }
    return { count, max, alpha };
  }, initialImage);
  writeFileSync(testInfo.outputPath('held-delta.json'), JSON.stringify(delta));
  const held = await pixels(animation);
  expect(held.alphaHash).toBe(first.alphaHash);
  expect(held.ink).toBe(first.ink);
  expect(held.width).toBe(first.width);
  expect(delta.alpha).toBe(0);
  expect(delta.max).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Advance twenty frames', exact: true }).click();
  expect((await pixels(animation)).alphaHash).not.toBe(first.alphaHash);
  await page.getByRole('button', { name: 'Toggle fit', exact: true }).click();
  await expect(components).toHaveAttribute('data-fit', 'false');
  await page.getByRole('button', { name: 'Redraw held frame', exact: true }).click();
  expect((await pixels(size)).width).toBeGreaterThan(fitted.width * 2);
  await page.getByRole('button', { name: 'Toggle fit', exact: true }).click();
  await expect(components).toHaveAttribute('data-fit', 'true');
  await page.getByRole('button', { name: 'Redraw held frame', exact: true }).click();
  expect(await pixels(size)).toEqual(fitted);
  await page.getByRole('button', { name: 'Replace animated job', exact: true }).click();
  await expect(components).toHaveAttribute('data-generation', '1');
  await page.getByRole('button', { name: 'Redraw held frame', exact: true }).click();
  expect((await pixels(animation)).ink).toBeGreaterThan(0);
  expect((await pixels(animation)).alphaHash).toBe(first.alphaHash);
  await page.getByRole('button', { name: 'Toggle animated job', exact: true }).click();
  await expect(components).toHaveAttribute('data-active', 'false');
  await expect(animation).toHaveCount(0);
  await page.getByRole('button', { name: 'Redraw held frame', exact: true }).click();
  expect(await pixels(size)).toEqual(fitted);
  await page.getByRole('button', { name: 'Toggle animated job', exact: true }).click();
  await expect(components).toHaveAttribute('data-active', 'true');
  await expect(animation).toBeVisible();
  await page.getByRole('button', { name: 'Redraw held frame', exact: true }).click();
  expect((await pixels(animation)).ink).toBeGreaterThan(0);
  expect((await pixels(animation)).alphaHash).toBe(first.alphaHash);

  // A fresh job born at the held stage age must retain the empty
  // random-zero pose, rather than inheriting the removed job's twenty frames.
  await page.evaluate(() => {
    Math.random = () => 0;
  });
  await page.getByRole('button', { name: 'Replace animated job', exact: true }).click();
  await expect(components).toHaveAttribute('data-generation', '2');
  await page.getByRole('button', { name: 'Redraw held frame', exact: true }).click();
  const empty = await pixels(animation);
  expect(empty.ink).toBe(0);
  await page.getByRole('button', { name: 'Redraw held frame', exact: true }).click();
  expect(await pixels(animation)).toEqual(empty);
  await page.evaluate(() => {
    Math.random = () => 0.25;
  });
  await page.getByRole('button', { name: 'Advance one frame', exact: true }).click();
  const resumed = await pixels(animation);
  expect(resumed.ink).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Redraw held frame', exact: true }).click();
  expect((await pixels(animation)).alphaHash).toBe(resumed.alphaHash);
  expect(await pixels(size)).toEqual(fitted);
  await expect(stage).toHaveAttribute('data-viewer-subscriptions', '1');
  await expect(stage.locator('[data-creator-field="largeName_txt"]').first()).toContainText(
    'Fitted tank',
  );
  await expect(stage.locator('[data-creator-field="largeAuthor_txt"]').first()).toHaveCSS(
    'opacity',
    ((0.35 * 253) / 255).toFixed(6),
  );
  const next = page.getByRole('button', { name: 'Next tank', exact: true });
  const box = (await next.boundingBox())!,
    host = (await stage.boundingBox())!;
  expect(box.x - host.x).toBeCloseTo(228, 1);
  expect(box.y - host.y).toBeCloseTo(394.7, 1);
  expect(box.width).toBeCloseTo(101.45, 1);
  const art = () =>
    next
      .locator('img, svg')
      .first()
      .evaluate((node) =>
        node.tagName.toLowerCase() === 'img' ? node.getAttribute('src') : node.innerHTML,
      );
  await page.mouse.move(0, 0);
  const idle = await art();
  await next.focus();
  await expect(page.getByLabel('Hover description')).toHaveText('Next tank');
  expect(await art()).not.toBe(idle);
  await next.press('Enter');
  await expect(page.getByLabel('Button clicks')).toHaveText('1');
  await page.getByRole('button', { name: 'Toggle disabled', exact: true }).click();
  await expect(next).toBeDisabled();
  await expect(page.getByLabel('Hover description')).toHaveText('');
  const disabled = await art();
  await page.getByRole('button', { name: 'Toggle disabled', exact: true }).click();
  await page.getByRole('button', { name: 'Toggle done', exact: true }).click();
  await expect(next).toBeDisabled();
  expect(await art()).toBe(disabled);
  await stage.screenshot();
  await page.getByRole('button', { name: 'Unmount artwork', exact: true }).click();
  await expect(stage).toHaveAttribute('data-viewer-subscriptions', '0');
  await expect(size).toHaveCount(0);
  await page.getByLabel('Fixture').selectOption('hotkey-input');
  await expect(stage).toHaveAttribute('data-viewer-subscriptions', '0');
  expect(errors).toEqual([]);
});
