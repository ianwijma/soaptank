import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TankDesign } from '../src/game/core/types';
import { waitForMainMenu } from './helpers/main-menu';
import { openMyTanks } from './helpers/journey/editor';

// The cards of My tanks are drawn by one shared renderer (plan, section 8, step 9, row D2): on one
// off-screen canvas, when a card scrolls into view, and each picture once.
const data = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'));
const library: TankDesign[] = [...data.avatar_defaults, ...data.enemy_tanks]
  .slice(0, 40)
  .map((tank: TankDesign, i: number) => ({ ...tank, id: `L9${i}`, name: `Card ${i}` }));

test('library cards draw when they scroll into view, all on one canvas', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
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
    // The canvases that were turned into a card picture.
    const pictured = new Set<HTMLCanvasElement>(),
      toDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      // A card is 110 CSS pixels at two canvas pixels each.
      if (this.width === 220 && this.height === 220) pictured.add(this);
      return toDataURL.apply(this, args as never);
    };
    (window as unknown as { __cards: () => number }).__cards = () => pictured.size;
  }, library);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  const cards = page.locator('.saved-tanks article'),
    pictures = page.locator('.saved-tanks .tank-preview');
  await expect(cards).toHaveCount(40);
  // The cards in view are drawn, the ones far below are not.
  await expect(pictures.first()).toBeVisible();
  await expect
    .poll(() => pictures.first().evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(220);
  // Every drawn picture shows a tank (it has opaque pixels), and different tanks differ.
  const shown = await pictures.evaluateAll(async (images: HTMLImageElement[]) => {
    const inked: number[] = [];
    for (const img of images) {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 200) n++;
      inked.push(n);
    }
    return { inked, sources: new Set(images.map((img) => img.src)).size };
  });
  expect(Math.min(...shown.inked)).toBeGreaterThan(500);
  expect(shown.sources).toBe(shown.inked.length);
  const card = (i: number) => cards.nth(i).locator('.tank-preview');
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
