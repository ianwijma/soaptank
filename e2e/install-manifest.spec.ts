import { expect, test, type Page } from '@playwright/test';

// The game can be installed: the page names a manifest and an iPhone icon, and both are served.

type Icon = { src: string; sizes: string; type: string; purpose: string };

/** The size the browser decodes an image to, and how opaque its top left pixel is. */
const decode = (page: Page, src: string) =>
  page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const context = document.createElement('canvas').getContext('2d')!;
    context.drawImage(image, 0, 0);
    return {
      size: `${image.naturalWidth}x${image.naturalHeight}`,
      cornerAlpha: context.getImageData(0, 0, 1, 1).data[3],
    };
  }, src);

test('the manifest is served, parses and its icons load', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const response = await request.get(href!);
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toContain('application/manifest+json');

  const manifest = await response.json();
  expect(manifest).toMatchObject({
    name: await page.title(),
    short_name: 'Soap Tank',
    description: await page.locator('meta[name="description"]').getAttribute('content'),
    start_url: '/',
    display: 'fullscreen',
    background_color: '#08171e',
    theme_color: '#08171e',
  });
  const icons: Icon[] = manifest.icons;
  expect(icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual([
    '192x192 any',
    '512x512 any',
    '512x512 maskable',
  ]);
  for (const icon of icons) {
    const file = await request.get(icon.src);
    expect(file.headers()['content-type']).toBe(icon.type);
    const image = await decode(page, icon.src);
    expect(image.size).toBe(icon.sizes);
    // A launcher cuts its own shape out of a maskable icon, so that one has no empty corners.
    expect(image.cornerAlpha).toBe(icon.purpose === 'maskable' ? 255 : 0);
  }

  // iOS rounds the corners itself and would show empty ones as black.
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect(await decode(page, apple!)).toEqual({ size: '180x180', cornerAlpha: 255 });
});
