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

test('the page asks iOS for a full-screen web app with a see-through status bar', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute(
    'content',
    'yes',
  );
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
    'content',
    'yes',
  );
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
    'content',
    'Soap Tank',
  );
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute(
    'content',
    'black-translucent',
  );
});

test('every iPhone screen size has a startup image of its own size', async ({ page, request }) => {
  await page.goto('/');
  const links = await page.locator('link[rel="apple-touch-startup-image"]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      href: node.getAttribute('href')!,
      media: node.getAttribute('media')!,
    })),
  );
  expect(links.length).toBeGreaterThanOrEqual(20);
  expect(new Set(links.map((link) => link.media)).size).toBe(links.length);
  const orientations = links.map((link) => link.media.match(/orientation: (\w+)/)![1]);
  expect(orientations.filter((o) => o === 'portrait')).toHaveLength(links.length / 2);
  expect(orientations.filter((o) => o === 'landscape')).toHaveLength(links.length / 2);
  for (const { href, media } of links) {
    // The media query names the screen in points (as held upright) and the ratio; the file has
    // the pixels, with the sides swapped for landscape.
    const [, portraitWidth, portraitHeight, ratio, orientation] = media.match(
      /device-width: (\d+)px.*device-height: (\d+)px.*pixel-ratio: (\d+).*orientation: (\w+)/,
    )!;
    const [width, height] =
      orientation === 'landscape'
        ? [portraitHeight, portraitWidth]
        : [portraitWidth, portraitHeight];
    const response = await request.get(href);
    expect(response.headers()['content-type']).toBe('image/png');
    const png = await response.body();
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    // The blurred reef and the icon (decision 278): at most 400 KB each.
    expect(png.length, `${href} is ${png.length} bytes`).toBeLessThanOrEqual(400 * 1024);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([
      Number(width) * Number(ratio),
      Number(height) * Number(ratio),
    ]);
  }
});

test('the launch pictures have new addresses; the old ones (v0.6.0) still answer, not for a year', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const hrefs = await page
    .locator('link[rel="apple-touch-startup-image"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')!));
  // Every page address is a versioned one, and cached for good.
  for (const href of hrefs) expect(href).toMatch(/\/startup\/\d+x\d+-2\.png$/);
  const fresh = await request.get(hrefs[0]!);
  expect(fresh.headers()['cache-control']).toContain('immutable');
  // The addresses of v0.6.0 answer with the same picture, without the year of "immutable".
  const old = await request.get(hrefs[0]!.replace('-2.png', '.png'));
  expect(old.status()).toBe(200);
  expect(old.headers()['content-type']).toBe('image/png');
  expect(old.headers()['cache-control']).not.toContain('immutable');
  expect((await old.body()).equals(await fresh.body())).toBe(true);
});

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
    // The loading screen's average colour (decision 289); the browser bar keeps the dark one.
    background_color: '#747f78',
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
    // Every manifest icon is a full opaque square (the branding art has its own background).
    expect(image.cornerAlpha).toBe(255);
  }

  // iOS rounds the corners itself and would show empty ones as black.
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect(await decode(page, apple!)).toEqual({ size: '180x180', cornerAlpha: 255 });
});
