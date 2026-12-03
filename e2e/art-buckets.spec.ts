import { expect, test, type Page } from '@playwright/test';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { startNewGame } from './helpers/journey/play';
import { ARTWORK_BUCKETS, ARTWORK_SCALE } from '../src/game/render/sharpness';

// The main game draws its artwork at a scale bucket (1, 2, 4 or 8 pixels per stage pixel): the smallest
// one at least the canvas resolution. The renderer writes what it holds on the canvas as `data-art-*`:
// the bucket, the pictures kept beyond the base, and the fewest texels any of the player's pictures
// has per stage pixel it covers.
const STAGE_WIDTH = 550;

interface Art {
  bucket: number;
  extra: number;
  density: number;
  resolution: number;
  shown: number;
}
const read = (page: Page): Promise<Art> =>
  page.locator('.game-canvas canvas').evaluate((node, stageWidth) => {
    const el = node as HTMLCanvasElement;
    return {
      bucket: Number(el.dataset.artBucket),
      extra: Number(el.dataset.artExtra),
      density: Number(el.dataset.artDensity),
      resolution: el.width / stageWidth,
      // Device pixels per stage pixel as shown on the screen.
      shown: (el.getBoundingClientRect().width * window.devicePixelRatio) / stageWidth,
    };
  }, STAGE_WIDTH);
const ruleFor = (resolution: number) =>
  ARTWORK_BUCKETS.find((b) => b >= resolution - 1e-6) ?? ARTWORK_BUCKETS.at(-1)!;

async function start(page: Page, width: number, height: number, scale: number) {
  const cdp = await page.context().newCDPSession(page);
  const set = (w: number, h: number, s: number) =>
    cdp.send('Emulation.setDeviceMetricsOverride', {
      width: w,
      height: h,
      deviceScaleFactor: s,
      mobile: false,
    });
  await set(width, height, scale);
  await openGame(page);
  await startNewGame(page);
  return set;
}

test('the bucket follows the canvas resolution on a small window at device scale 1', async ({
  page,
}) => {
  test.slow();
  const errors = watchForPageErrors(page);
  await start(page, 700, 700, 1);
  await expect
    .poll(async () => (await read(page)).resolution, { timeout: 20000 })
    .toBeGreaterThan(1);
  const { resolution } = await read(page);
  expect(resolution).toBeLessThan(2);
  // Between 1 and 2 the bucket is the base, which the pack always holds: nothing extra is kept.
  await expect
    .poll(async () => (await read(page)).bucket, { timeout: 20000 })
    .toBe(ruleFor(resolution));
  expect((await read(page)).bucket).toBe(ARTWORK_SCALE);
  expect((await read(page)).extra).toBe(0);
  expect(errors).toEqual([]);
});

test('a stage shown at its own size on a 1x screen gets bucket 1, which holds less than the base', async ({
  page,
}) => {
  test.slow();
  const errors = watchForPageErrors(page);
  await start(page, 560, 700, 1);
  await expect
    .poll(async () => (await read(page)).resolution, { timeout: 20000 })
    .toBeGreaterThan(0);
  const { resolution } = await read(page);
  expect(resolution).toBe(1);
  await expect.poll(async () => (await read(page)).bucket, { timeout: 30000 }).toBe(1);
  const art = await read(page);
  expect(art.extra).toBeGreaterThan(0);
  expect(art.density).toBeGreaterThanOrEqual(art.shown - 0.01);
  expect(errors).toEqual([]);
});

test('the artwork gets a bigger bucket after the background work, and the old one is released', async ({
  page,
}) => {
  test.slow();
  const errors = watchForPageErrors(page);
  const set = await start(page, 1500, 1000, 2);
  await expect
    .poll(async () => (await read(page)).resolution, { timeout: 20000 })
    .toBeGreaterThan(3);
  const { resolution } = await read(page);
  const wanted = ruleFor(resolution);
  expect(wanted).toBe(4);
  // The game keeps drawing with the bucket it has, then switches.
  await expect.poll(async () => (await read(page)).bucket, { timeout: 60000 }).toBe(wanted);
  const big = await read(page);
  expect(big.extra).toBeGreaterThan(0);
  // Artwork is drawn at least as large as it is shown: texels per stage pixel against device pixels
  // per stage pixel.
  expect(big.density).toBeGreaterThanOrEqual(big.shown - 0.01);
  // Back to a small window on a 1x screen: the bucket of 4 goes, its pictures are released.
  await set(700, 700, 1);
  await expect.poll(async () => (await read(page)).resolution, { timeout: 20000 }).toBeLessThan(2);
  const small = await read(page);
  await expect
    .poll(async () => (await read(page)).bucket, { timeout: 60000 })
    .toBe(ruleFor(small.resolution));
  await expect.poll(async () => (await read(page)).extra, { timeout: 20000 }).toBe(0);
  const back = await read(page);
  expect(back.density).toBeGreaterThanOrEqual(back.shown - 0.01);
  expect(back.density).toBeLessThan(big.density);
  expect(errors).toEqual([]);
});
