import { expect, test } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign } from '../src/game/core/types';
import { waitForMainMenu } from './helpers/main-menu';
import { openMyTanks } from './helpers/journey/editor';
import { useRealPictures } from './helpers/photoreal';

// The cards of My tanks are drawn by one shared picture maker (plan, section 8, step 9, row D2): on
// one off-screen canvas, when a card scrolls into view, and each picture once.
const data = builtInTanks;
const library: TankDesign[] = [...data.avatar_defaults, ...data.enemy_tanks]
  .slice(0, 40)
  .map((tank: TankDesign, i: number) => ({ ...tank, id: `L9${i}`, name: `Card ${i}` }));

test('library cards draw when they scroll into view, all on one canvas', async ({ page }) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The real maker: the light one of the test build has no graphics context to share.
  await useRealPictures(page);
  await page.addInitScript((tanks) => {
    const key = 'soaptank.profile.v1';
    if (!localStorage.getItem(key))
      localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          tankViewerHelpSeen: true,
          creatorHelpSeen: true,
          tanks,
          settings: {},
        }),
      );
    // The canvases with a graphics context that a card's picture was copied from: the workshop
    // card's 96 CSS pixels (decision 119: one card) at two canvas pixels each. A card's own canvas
    // is on the page; the shared one is not.
    const makers = new WeakSet<HTMLCanvasElement>(),
      pictured = new Set<HTMLCanvasElement>(),
      getContext = HTMLCanvasElement.prototype.getContext,
      drawImage = CanvasRenderingContext2D.prototype.drawImage;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      const context = (getContext as (...a: unknown[]) => unknown).apply(this, args);
      if (context && String(args[0]).startsWith('webgl')) makers.add(this);
      return context;
    } as typeof getContext;
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      const [source] = args;
      if (
        this.canvas.width === 192 &&
        this.canvas.height === 192 &&
        source instanceof HTMLCanvasElement &&
        !source.isConnected &&
        makers.has(source)
      )
        pictured.add(source);
      return (drawImage as (...a: unknown[]) => void).apply(this, args);
    } as typeof drawImage;
    (window as unknown as { __cards: () => number }).__cards = () => pictured.size;
  }, library);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  const cards = page.locator('.saved-tanks article'),
    pictures = page.locator('.saved-tanks .tank-preview[data-picture="ready"]');
  await expect(cards).toHaveCount(40);
  // The cards in view are drawn, the ones far below are not.
  await expect(pictures.first()).toBeVisible();
  expect(await pictures.first().evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBe(192);
  // Every drawn picture shows a tank (it has opaque pixels), and different tanks differ.
  const shown = await pictures.evaluateAll((canvases: HTMLCanvasElement[]) => {
    const inked = canvases.map((canvas) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 200) n++;
      return n;
    });
    return { inked, sources: new Set(canvases.map((canvas) => canvas.toDataURL())).size };
  });
  expect(Math.min(...shown.inked)).toBeGreaterThan(500);
  expect(shown.sources).toBe(shown.inked.length);
  const card = (i: number) => cards.nth(i).locator('.tank-preview[data-picture="ready"]');
  await expect(card(0)).toHaveCount(1);
  await expect(card(30)).toHaveCount(0);
  expect(await pictures.count()).toBeLessThan(20);
  // Scrolling to the end draws the cards that come into view, and leaves the ones passed over.
  await page.locator('.saved-tanks').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(card(39)).toHaveCount(1);
  await expect(card(20)).toHaveCount(0);
  // One canvas, so one graphics context, drew every picture.
  expect(
    await page.evaluate(() => (window as unknown as { __cards: () => number }).__cards()),
  ).toBe(1);
  expect(errors).toEqual([]);
});

// Decision 275: a page without `data-look` is photoreal, so the shell must have set it before a
// Classic player's pictures are asked for. The test build's maker draws one exact blue.
test('a Classic player never gets a photoreal picture, not for one frame', async ({ page }) => {
  await page.addInitScript(
    (tanks) => {
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 13,
          tankViewerHelpSeen: true,
          creatorHelpSeen: true,
          tanks,
          settings: { look: 'classic' },
        }),
      );
      const seen = { photoreal: 0 };
      (window as unknown as { __classic: typeof seen }).__classic = seen;
      const frame = () => {
        for (const canvas of document.querySelectorAll<HTMLCanvasElement>('canvas.tank-preview')) {
          const data = canvas
            .getContext('2d')!
            .getImageData(0, 0, canvas.width, canvas.height).data;
          for (let i = 0; i < data.length; i += 4)
            if (
              data[i] === 42 &&
              data[i + 1] === 123 &&
              data[i + 2] === 216 &&
              data[i + 3] === 255
            ) {
              seen.photoreal++;
              break;
            }
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    },
    library.slice(0, 6),
  );
  await page.goto('/library');
  await page.getByRole('button', { name: 'Play' }).click();
  const first = page.locator('.saved-tanks article canvas.tank-preview').first();
  await expect(first).toHaveAttribute('data-picture', 'ready');
  expect(await page.locator('html').getAttribute('data-look')).toBe('classic');
  expect(
    await page.evaluate(
      () => (window as unknown as { __classic: { photoreal: number } }).__classic.photoreal,
    ),
  ).toBe(0);
});

// Row D3: a card is a still picture; it plays while the pointer is over it, and a tap plays it on
// a touch screen. Only one plays at a time.
async function openSmallLibrary(page: import('@playwright/test').Page, count = 6) {
  await page.addInitScript(
    (tanks) => {
      const key = 'soaptank.profile.v1';
      if (!localStorage.getItem(key))
        localStorage.setItem(
          key,
          JSON.stringify({
            version: 1,
            tankViewerHelpSeen: true,
            creatorHelpSeen: true,
            tanks,
            settings: {},
          }),
        );
    },
    library.slice(0, count),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  const holder = (i: number) =>
    page.locator('.saved-tanks article').nth(i).locator('.tank-card-holder');
  await expect(holder(5).locator('.tank-preview')).toHaveAttribute('data-picture', 'ready');
  await expect(holder(0).locator('.tank-preview')).toHaveAttribute('data-picture', 'ready');
  return holder;
}
/** What a card's canvas shows now. */
const pixels = (image: import('@playwright/test').Locator) =>
  image.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
const playing = (holder: import('@playwright/test').Locator, on: boolean) =>
  expect(holder).toHaveAttribute('data-playing', String(on));

test('a card plays while the pointer is over it and goes back to its still picture', async ({
  page,
}) => {
  const holder = await openSmallLibrary(page),
    first = holder(0),
    image = first.locator('.tank-preview'),
    still = await pixels(image);
  await playing(first, false);
  await first.hover();
  await playing(first, true);
  // Pictures keep coming, each of a later frame.
  const seen = new Set<string>();
  await expect
    .poll(async () => {
      seen.add(await pixels(image));
      return seen.size;
    })
    .toBeGreaterThan(3);
  // Pointing at another card moves the play there.
  await holder(1).hover();
  await playing(holder(1), true);
  await playing(first, false);
  await expect.poll(() => pixels(image)).toBe(still);
  // Leaving the cards ends it.
  await page.mouse.move(2, 2);
  await playing(holder(1), false);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });
  test('a tap plays a card without opening it, and the next tap stops it', async ({ page }) => {
    const holder = await openSmallLibrary(page),
      first = holder(0),
      image = first.locator('.tank-preview'),
      still = await pixels(image);
    await first.tap();
    await playing(first, true);
    await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
    await expect.poll(() => pixels(image)).not.toBe(still);
    // A tap on another card plays that one and stops this one.
    await holder(1).tap();
    await playing(holder(1), true);
    await playing(first, false);
    await expect.poll(() => pixels(image)).toBe(still);
    // A second tap on the same card stops it.
    await holder(1).tap();
    await playing(holder(1), false);
    await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  });

  test('a card that is tapped and then scrolled out of view stops playing', async ({ page }) => {
    const holder = await openSmallLibrary(page, 40),
      first = holder(0);
    await first.tap();
    await playing(first, true);
    await page.locator('.saved-tanks').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await playing(first, false);
    // Back in view it shows its still picture and a tap plays it again.
    await page.locator('.saved-tanks').evaluate((el) => el.scrollTo(0, 0));
    await first.tap();
    await playing(first, true);
  });
});
