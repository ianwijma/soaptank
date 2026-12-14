import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { openGame, reloadGame, useClassicLook, watchForPageErrors } from './helpers/journey/app';
import { continueWithSavedAvatars, pauseGame, startNewGame } from './helpers/journey/play';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { PROFILE_VERSION } from '../src/game/core/profile-version';
import type { TankDesign } from '../src/game/core/types';
import { ARTWORK_BUCKETS, ARTWORK_SCALE, ARTWORK_SETTLE_MS } from '../src/game/render/sharpness';

// The main game draws its artwork at a scale bucket (2, 4 or 8 pixels per stage pixel): the smallest
// one at least the canvas resolution. The renderer writes what it holds on the canvas as `data-art-*`:
// the bucket, the pictures kept beyond the base, and the fewest texels any of the player's pictures
// has per stage pixel it covers. The window sizes below give the resolutions the tests name; each
// test reads the resolution back and checks it before it relies on the bucket.
// The canvas covers the window, so its width in stage pixels is the window's over the draw size
// (the stage's CSS scale in a run), which the tests set through the stylesheet.
interface Art {
  bucket: number;
  extra: number;
  density: number;
  resolution: number;
  shown: number;
}
// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });
// The textures counted here are the classic pictures'; the new look draws the tank as shapes. A
// test that stores its own profile (startWithSavedAvatars) is not touched: this never writes over one.
test.beforeEach(({ page }) => useClassicLook(page));

const read = (page: Page): Promise<Art> =>
  page.locator('.game-canvas canvas').evaluate((node) => {
    const el = node as HTMLCanvasElement,
      rect = el.getBoundingClientRect(),
      draw = Number.parseFloat(
        getComputedStyle(document.querySelector('.site-shell')!).getPropertyValue('--draw-size'),
      ),
      stageWidth = rect.width / draw;
    return {
      bucket: Number(el.dataset.artBucket),
      extra: Number(el.dataset.artExtra),
      density: Number(el.dataset.artDensity),
      resolution: el.width / stageWidth,
      // Device pixels per stage pixel as shown on the screen.
      shown: (rect.width * window.devicePixelRatio) / stageWidth,
    };
  });
/** Sets the draw size (CSS pixels per stage pixel) through the stylesheet, as the page's own rule does. */
const setDrawSize = (page: Page, drawSize: number) =>
  page.addStyleTag({ content: `.site-shell{--draw-size:${drawSize}!important}` });
const ruleFor = (resolution: number) =>
  ARTWORK_BUCKETS.find((b) => b >= resolution - 1e-6) ?? ARTWORK_BUCKETS.at(-1)!;

async function start(
  page: Page,
  width: number,
  height: number,
  scale: number,
  run: (page: Page) => Promise<void> = startNewGame,
  // 1: the game's canvas resolution is the device scale, whatever window the test names.
  drawSize = 1,
) {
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
  await setDrawSize(page, drawSize);
  await run(page);
  // The flash that opens a run fades: a pause holds the flashes of its moment, and the window
  // changing size by a few pixels draws the held picture anew (the view is the window's), so a
  // flash still on screen would be in the first picture and not in the next.
  await page.waitForTimeout(3500);
  return Object.assign(set, { cdp });
}

// The stage fills a narrow window's width: 540 px shows it just under its own size (the canvas never
// goes below 1, and at device scale 2 steps up to 2); 700 px shows it between 1x and 2x.
for (const { name, width, scale, draw, resolution } of [
  { name: 'resolution 1', width: 540, scale: 1, draw: 1, resolution: (r: number) => r === 1 },
  {
    name: 'between 1 and 2',
    width: 700,
    scale: 1,
    draw: 1.5,
    resolution: (r: number) => r > 1 && r < 2,
  },
  { name: 'resolution 2', width: 540, scale: 2, draw: 1, resolution: (r: number) => r === 2 },
])
  test(`at ${name} the game draws the base copy and nothing extra`, async ({ page }) => {
    test.slow();
    const errors = watchForPageErrors(page);
    await start(page, width, 700, scale, startNewGame, draw);
    await expect
      .poll(async () => resolution((await read(page)).resolution), { timeout: 20000 })
      .toBe(true);
    // Long enough for a change to have been decided, drawn and switched to.
    await page.waitForTimeout(ARTWORK_SETTLE_MS + 2000);
    await expect
      .poll(async () => (await read(page)).density, { timeout: 20000 })
      .toBeGreaterThan(0);
    const art = await read(page);
    expect(art.bucket).toBe(ARTWORK_SCALE);
    expect(art.extra).toBe(0);
    expect(art.density).toBeGreaterThanOrEqual(art.shown - 0.01);
    expect(errors).toEqual([]);
  });

test('the artwork gets a bigger bucket after the background work, and the old one is released', async ({
  page,
}) => {
  test.slow();
  const errors = watchForPageErrors(page);
  const set = await start(page, 1500, 1000, 2, startNewGame, 2);
  await expect
    .poll(async () => (await read(page)).resolution, { timeout: 20000 })
    .toBeGreaterThan(2);
  const { resolution } = await read(page);
  const wanted = ruleFor(resolution);
  expect(wanted).toBe(4); // this window at device scale 2 asks for a resolution between 2 and 4
  // The game keeps drawing with the bucket it has, then switches.
  await expect.poll(async () => (await read(page)).bucket, { timeout: 60000 }).toBe(wanted);
  const big = await read(page);
  expect(big.extra).toBeGreaterThan(0);
  // Artwork is drawn at least as large as it is shown: texels per stage pixel against device pixels
  // per stage pixel.
  expect(big.density).toBeGreaterThanOrEqual(big.shown - 0.01);
  // Back to a small window on a 1x screen at draw size 1: the bucket of 4 goes, its pictures are
  // released.
  await setDrawSize(page, 1);
  await set(700, 700, 1);
  await expect.poll(async () => (await read(page)).resolution, { timeout: 20000 }).toBeLessThan(2);
  await expect.poll(async () => (await read(page)).bucket, { timeout: 60000 }).toBe(ARTWORK_SCALE);
  await expect.poll(async () => (await read(page)).extra, { timeout: 20000 }).toBe(0);
  const back = await read(page);
  expect(back.density).toBeGreaterThanOrEqual(back.shown - 0.01);
  expect(back.density).toBeLessThan(big.density);
  expect(errors).toEqual([]);
});

/** The window as the browser shows it, and where in it the game area is, as fractions of it. */
interface Picture {
  png: string;
  area: number[];
}
// Through DevTools: Playwright's own screenshots do not know about the emulated device scale.
async function picture(page: Page, cdp: CDPSession): Promise<Picture> {
  const area = await page.locator('.game-canvas canvas').evaluate((node) => {
    const r = node.getBoundingClientRect();
    return [r.x / innerWidth, r.y / innerHeight, r.width / innerWidth, r.height / innerHeight];
  });
  return { png: (await cdp.send('Page.captureScreenshot')).data, area };
}

/** The mean difference of the game area in two such pictures, scaled to one size so that two
 * device scales can be compared, and the spread of brightness of the second. */
const compare = (page: Page, before: Picture, after: Picture) =>
  page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async ({ png, area: [x, y, w, h] }) => {
          const blob = await (await fetch(`data:image/png;base64,${png}`)).blob(),
            image = await createImageBitmap(blob),
            context = new OffscreenCanvas(256, 256).getContext('2d')!,
            { width, height } = image;
          context.drawImage(image, x * width, y * height, w * width, h * height, 0, 0, 256, 256);
          return context.getImageData(0, 0, 256, 256).data;
        }),
      );
      let difference = 0,
        sum = 0,
        squares = 0;
      const pixels = b.length / 4;
      for (let i = 0; i < b.length; i += 4) {
        const light = (b[i] + b[i + 1] + b[i + 2]) / 3;
        sum += light;
        squares += light * light;
        difference += Math.abs(light - (a[i] + a[i + 1] + a[i + 2]) / 3);
      }
      return {
        difference: difference / pixels,
        spread: Math.sqrt(squares / pixels - (sum / pixels) ** 2),
      };
    },
    [before, after],
  );

/** The largest difference of any colour channel of any pixel in the game area of two pictures of
 * one size, at full size: one small leaf moving shows. */
const largestDifference = (page: Page, first: Picture, second: Picture) =>
  page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async ({ png, area: [x, y, w, h] }) => {
          const blob = await (await fetch(`data:image/png;base64,${png}`)).blob(),
            image = await createImageBitmap(blob),
            context = new OffscreenCanvas(image.width, image.height).getContext('2d')!,
            // Whole pixels inside the area.
            left = Math.ceil(x * image.width),
            top = Math.ceil(y * image.height);
          context.drawImage(image, 0, 0);
          return context.getImageData(
            left,
            top,
            Math.floor((x + w) * image.width) - left,
            Math.floor((y + h) * image.height) - top,
          );
        }),
      );
      if (a.width !== b.width || a.height !== b.height) return 255;
      let largest = 0;
      for (let i = 0; i < a.data.length; i++)
        largest = Math.max(largest, Math.abs(a.data[i] - b.data[i]));
      return largest;
    },
    [first, second],
  );

const HIDDEN_DIALOG = '[role="dialog"] { opacity: 0 !important }';

/** The edit menu needs a tank of some level: start from saved avatars, above the first one. */
async function startWithSavedAvatars(page: Page) {
  const avatars: TankDesign[] = builtInTanks.avatar_defaults;
  const starter = avatars[0];
  await page.evaluate(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      // The current version: an older one would move the classic look to the new one (decision 171).
      version: PROFILE_VERSION,
      creatorHelpSeen: true,
      tankViewerHelpSeen: true,
      secondaryHelpSeen: true,
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: { ...DEFAULT_SETTINGS, look: 'classic' },
      progression: [starter, avatars.find((t) => t.name === 'Sturdy')!, starter],
    },
  );
  await reloadGame(page);
  await continueWithSavedAvatars(page);
}

// The screens that hold the picture and can be left open for as long as a switch takes.
for (const { screen, dialog, run, open } of [
  { screen: 'a pause', dialog: 'Paused', run: startNewGame, open: pauseGame },
  {
    screen: 'the open edit menu',
    dialog: 'Upgrade your tank',
    run: startWithSavedAvatars,
    open: async (page: Page) => {
      await page.locator('.game-canvas').focus();
      await visitAdjacentFieldAndReturn(page);
      await page.getByRole('button', { name: 'Edit your tank', exact: true }).click();
      await expect(page.locator('.upgrade-dim')).toHaveAttribute('data-dim-progress', '39', {
        timeout: 15000,
      });
      // The menu's tank pictures keep moving: leave them out of every picture.
      await page.addStyleTag({ content: HIDDEN_DIALOG });
    },
  },
])
  test(`a bucket switch behind ${screen} renders the held picture again with the new textures`, async ({
    page,
  }) => {
    test.slow();
    const errors = watchForPageErrors(page);
    page.on('console', (message) => {
      // A destroyed texture shows as a thrown error or as a WebGL or Pixi message.
      if (message.type() === 'error' || /texture|WebGL: INVALID/i.test(message.text()))
        errors.push(message.text());
    });
    // The device scale goes from the base's resolution to one above 2. The window changes by a few
    // pixels with it: an emulated scale change alone is not announced to the page.
    const set = await start(page, 700, 700, 1, run);
    const panel = page.getByRole('dialog', { name: dialog, exact: true });
    await open(page);
    await page.mouse.move(0, 0);
    // The dim over the whole window is in at its full 50% before the first picture: a picture of
    // a dim that is still coming in is not the picture the held one is compared with.
    await expect
      .poll(() =>
        page
          .locator('.dim-layer')
          .first()
          .evaluate((node) => getComputedStyle(node).opacity),
      )
      .toBe('0.5');
    // Wait for the panel and its dim to settle.
    let before = await picture(page, set.cdp);
    await expect
      .poll(async () => {
        const last = before.png;
        await page.waitForTimeout(300);
        before = await picture(page, set.cdp);
        return before.png === last;
      })
      .toBe(true);
    expect((await read(page)).bucket).toBe(ARTWORK_SCALE);

    await set(704, 704, 3);
    await expect
      .poll(async () => (await read(page)).resolution, { timeout: 20000 })
      .toBeGreaterThan(2);
    const wanted = ruleFor((await read(page)).resolution);
    expect(wanted).toBeGreaterThan(ARTWORK_SCALE);
    await expect.poll(async () => (await read(page)).bucket, { timeout: 60000 }).toBe(wanted);
    await expect(panel).toBeVisible();
    const art = await read(page);
    expect(art.extra).toBeGreaterThan(0);
    expect(art.density).toBeGreaterThanOrEqual(art.shown - 0.01);
    // Across the switch the picture was rendered again, at another size and with sharper textures:
    // only that it still shows the same scene can be said.
    await page.waitForTimeout(500);
    const result = await compare(page, before, await picture(page, set.cdp));
    expect(result.spread).toBeGreaterThan(5);
    expect(result.difference).toBeLessThan(4);
    // After the switch it is held again: nothing in it moves. The panel is made invisible for these
    // two pictures, so that the game behind it is compared too, and because the browser now and then
    // rasters its glow and icons a few levels differently. One level is left for the browser's own
    // compositing, which differs so in some tens of pixels while the game draws nothing.
    const unseen = await page.addStyleTag({ content: HIDDEN_DIALOG });
    await page.waitForTimeout(500);
    const held = await picture(page, set.cdp);
    await page.waitForTimeout(500);
    expect(await largestDifference(page, held, await picture(page, set.cdp))).toBeLessThanOrEqual(
      1,
    );
    await unseen.evaluate((node) => (node as Element).remove());

    // And back down, which destroys the bigger textures under the held picture.
    await set(700, 700, 1);
    await expect
      .poll(async () => (await read(page)).bucket, { timeout: 60000 })
      .toBe(ARTWORK_SCALE);
    await page.waitForTimeout(500);
    const back = await compare(page, before, await picture(page, set.cdp));
    expect(back.spread).toBeGreaterThan(5);
    expect(back.difference).toBeLessThan(4);
    await expect(panel).toBeVisible();
    expect(errors).toEqual([]);
  });
