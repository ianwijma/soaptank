import { expect, test, type Page } from '@playwright/test';
import { gamePicture } from './helpers/game-picture';
import { openGame, useClassicLook, watchForPageErrors } from './helpers/journey/app';
import { playedFrames } from './helpers/journey/pilot';
import { startNewGame } from './helpers/journey/play';

// A phone takes the graphics context away from a tab in the background. While it is gone nothing
// is drawn or uploaded, the last picture stands in and the run stands still; both go on by
// themselves when it is back, or on a new canvas when it does not come back.
test.describe.configure({ mode: 'parallel' });
// The pixels read here are the classic look's.
test.beforeEach(({ page }) => useClassicLook(page));

interface Loss {
  extension: WEBGL_lose_context;
  lost: boolean;
  draws: number;
  /** Textures given their smaller copies: the game's artwork textures, once per upload. */
  uploads: number;
  /** Take the context away when `uploads` reaches this. */
  loseAtUpload: number;
  /** The context is back and nothing has been drawn on it yet. */
  blank: boolean;
  /** The frames the world had played when the first draw after a restore began. */
  framesAtRedraw?: number;
  /** The page goes to the background when the context is lost. */
  away: boolean;
  /** Uploads on any context, once a test counts them. */
  fresh: number;
}
type LossWindow = typeof window & {
  __contextLoss?: Loss;
  /** The journey pilot, in the page once `playedFrames` has run. */
  __soapTankJourneyPilot?: { played: () => { frames: number } | undefined };
};

/** Hold on to the game canvas's loss extension and count what is done with its context. */
async function watchContext(page: Page) {
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.game-canvas canvas')!;
    // Asking again for the context a canvas already has returns that same context.
    const gl = canvas.getContext('webgl2')!;
    // The extension cannot be asked for again while the context is lost: keep it.
    const state: Loss = {
      extension: gl.getExtension('WEBGL_lose_context')!,
      lost: false,
      draws: 0,
      uploads: 0,
      loseAtUpload: Infinity,
      blank: false,
      away: false,
      fresh: 0,
    };
    const elements = gl.drawElements.bind(gl),
      arrays = gl.drawArrays.bind(gl),
      mipmaps = gl.generateMipmap.bind(gl);
    const drawing = () => {
      state.draws++;
      if (!state.blank) return;
      state.blank = false;
      state.framesAtRedraw = (window as LossWindow).__soapTankJourneyPilot?.played()?.frames;
    };
    gl.drawElements = (...args) => {
      drawing();
      elements(...args);
    };
    gl.drawArrays = (...args) => {
      drawing();
      arrays(...args);
    };
    gl.generateMipmap = (...args) => {
      mipmaps(...args);
      if (++state.uploads === state.loseAtUpload) state.extension.loseContext();
    };
    canvas.addEventListener('webglcontextlost', () => {
      state.lost = true;
      // (After the game's own listener: it has heard of the loss.)
      if (!state.away) return;
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    canvas.addEventListener('webglcontextrestored', () => {
      state.lost = false;
      state.blank = true;
      state.framesAtRedraw = undefined;
      // A slow first frame: several steps are due by the time it can be drawn.
      const until = performance.now() + 100;
      while (performance.now() < until);
    });
    (window as LossWindow).__contextLoss = state;
  });
}

const context = (page: Page) =>
  page.evaluate(() => {
    const { lost, draws, uploads, framesAtRedraw } = (window as LossWindow).__contextLoss!;
    return { lost, draws, uploads, framesAtRedraw };
  });

/**
 * With `away` the page goes to the background in the same moment, as on a phone: until `comeBack` no
 * time counts towards a new canvas, however slow the machine is.
 */
async function loseContext(page: Page, away = false) {
  await page.evaluate((away) => {
    const state = (window as LossWindow).__contextLoss!;
    state.away = away;
    state.extension.loseContext();
  }, away);
  await expect.poll(async () => (await context(page)).lost).toBe(true);
}

async function restoreContext(page: Page) {
  await page.evaluate(() => (window as LossWindow).__contextLoss!.extension.restoreContext());
  await expect.poll(async () => (await context(page)).lost).toBe(false);
}

/** The page is in front again. */
const comeBack = (page: Page) =>
  page.evaluate(() => {
    delete (document as { visibilityState?: unknown }).visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });

/** Errors the page threw, and WebGL's complaints about objects of the old context. */
function watchForErrors(page: Page) {
  const errors = watchForPageErrors(page);
  page.on('console', (message) => {
    const text = message.text();
    // A renderer taken down on a lost context asks to release it once more: said, and harmless.
    if (/loseContext: context already lost/.test(text)) return;
    if (message.type() === 'error' || /INVALID_|does not belong/.test(text)) errors.push(text);
  });
  return errors;
}

/** Animation frames of the page, so that "nothing happens" is watched over real frames. */
const pageFrames = (page: Page, count: number) =>
  page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
  }, count);

/**
 * What a screenshot of the game canvas shows.
 * `varied`: the share of pixels that differ clearly from the last one; next to nothing for a
 * canvas with no picture, which is one flat colour.
 * `changed`: the share of pixels that differ clearly from those of `before`.
 * `guns`: the yellow pixels in the centre, where the camera keeps the player: the starter tank's
 * two guns, which are drawn from artwork textures.
 */
const look = (page: Page, picture: Buffer, before: Buffer = picture) =>
  page.evaluate(
    async (pngs) => {
      const [now, then] = await Promise.all(
        pngs.map(async (png) => {
          const image = await createImageBitmap(
            new Blob([new Uint8Array(png)], { type: 'image/png' }),
          );
          const drawing = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
          drawing.drawImage(image, 0, 0);
          return drawing.getImageData(0, 0, image.width, image.height);
        }),
      );
      const { data, width, height } = now!,
        differs = (a: number, b: Uint8ClampedArray, at: number) =>
          [0, 1, 2].some((c) => Math.abs(data[a + c]! - b[at + c]!) > 32);
      let varied = 0,
        changed = 0,
        guns = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (differs(i, data, data.length - 4)) varied++;
        if (differs(i, then!.data, i)) changed++;
        const x = (i / 4) % width,
          y = Math.floor(i / 4 / width),
          central = Math.abs(x - width / 2) < 48 && Math.abs(y - height / 2) < 48;
        if (central && data[i]! > 150 && data[i + 1]! > 120 && data[i + 2]! < 90) guns++;
      }
      const pixels = width * height;
      return { varied: varied / pixels, changed: changed / pixels, guns };
    },
    [[...picture], [...before]],
  );

/** The game picture is on the canvas: field, HUD and tank. */
const SHOWN = 0.2;
/** Pictures of the next artwork bucket uploaded before the context goes. */
const LOSE_AFTER_UPLOADS = 15;

test(`a run stands still without its graphics context and goes on with its picture`, async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors = watchForErrors(page);
  await openGame(page);
  await startNewGame(page);
  await watchContext(page);
  // The flash that opens a run fades first.
  await page.waitForTimeout(3500);
  const run = await playedFrames(page);

  const picture = await gamePicture(page),
    shown = await look(page, picture);
  expect(shown.varied, 'the game is on the canvas').toBeGreaterThan(SHOWN);
  expect(shown.guns, 'the tank is in the picture').toBeGreaterThan(100);
  // The world runs on between two pictures, so they are alike, not equal: only the tank bobs.
  // Missing captions, HUD or field would change far more, missing artwork the guns.
  const expectSamePicture = async () => {
    await expect(page.locator('.frozen-picture')).toHaveCount(0);
    const restored = await look(page, await gamePicture(page), picture);
    expect(restored.changed, 'the same picture is back').toBeLessThan(0.01);
    expect(restored.guns, 'the tank is back in it').toBeGreaterThan(shown.guns / 2);
    expect((await playedFrames(page)).run, 'the same run goes on').toBe(run.run);
  };

  await loseContext(page, true);
  // Longer than the 3 s after which a page in front gets a new canvas.
  await page.waitForTimeout(3500);
  const drawn = (await context(page)).draws,
    held = await playedFrames(page);
  await expect(page.locator('.frozen-picture'), 'the last picture stands in').toHaveCount(1);
  await pageFrames(page, 30);
  expect(await playedFrames(page), 'the world does not advance').toEqual(held);
  expect((await context(page)).draws, 'nothing is drawn').toBe(drawn);
  // The game holds by itself: no pause menu.
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await restoreContext(page);
  await comeBack(page);
  await expect
    .poll(async () => (await playedFrames(page)).frames, { message: 'play goes on by itself' })
    .toBeGreaterThan(held.frames);
  expect((await context(page)).framesAtRedraw, 'the world waits for the picture').toBe(held.frames);
  await expectSamePicture();

  // Again, and this time the browser keeps the context: a new canvas, and the same run.
  await page.locator('.game-canvas canvas').evaluate((node) => (node.dataset.old = 'yes'));
  await loseContext(page);
  const again = await playedFrames(page);
  await expect
    .poll(async () => (await playedFrames(page)).frames, {
      message: 'play goes on by itself',
      timeout: 60000,
    })
    .toBeGreaterThan(again.frames);
  await expect(page.locator('.game-canvas canvas')).not.toHaveAttribute('data-old', 'yes');
  await expectSamePicture();
  await expect(page.getByRole('alert').filter({ hasText: 'Graphics' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test(`the picture behind the pause panel comes back with the graphics context`, async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors = watchForErrors(page);
  await openGame(page);
  await startNewGame(page);
  await watchContext(page);
  // A pause holds the flashes of its moment: the one that opens a run fades first.
  await page.waitForTimeout(3500);
  await page.getByRole('button', { name: 'Pause game' }).click();
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await expect(paused).toBeVisible();
  await pageFrames(page, 5);
  const before = await gamePicture(page),
    frames = await playedFrames(page);
  expect((await look(page, before)).varied, 'the game is on the canvas').toBeGreaterThan(SHOWN);

  await loseContext(page, true);
  await expect(page.locator('.frozen-picture'), 'the last picture stands in').toHaveCount(1);
  expect((await look(page, await gamePicture(page))).varied).toBeGreaterThan(SHOWN);

  // A held picture is otherwise left on the canvas as it is, and the canvas comes back empty.
  await restoreContext(page);
  await comeBack(page);
  await expect.poll(async () => (await gamePicture(page)).equals(before)).toBe(true);
  expect(await playedFrames(page), 'the paused run is as it was').toEqual(frames);

  await paused.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(paused).toHaveCount(0);
  await expect
    .poll(async () => (await playedFrames(page)).frames, { message: 'play goes on' })
    .toBeGreaterThan(frames.frames);
  expect(errors).toEqual([]);
});

/**
 * A draw size of 3 asks for canvas resolution 3, which needs the bucket of 4. One of 1 is small
 * enough to give that bucket up for the base's again.
 */
const setDrawSize = (page: Page, size: 1 | 3) =>
  page.addStyleTag({ content: `.site-shell{--draw-size:${size}!important}` });

for (const moment of ['midway', 'on the last picture'] as const)
  test(`an artwork change waits for a graphics context lost ${moment}`, async ({ page }) => {
    test.setTimeout(120000);
    const errors = watchForErrors(page);
    await openGame(page);
    await startNewGame(page);
    await watchContext(page);
    // Not the frozen copy, which lies over it while the context is gone.
    const canvas = page.locator('.game-canvas canvas:not(.frozen-picture)'),
      bucket = (size: string) =>
        expect(canvas).toHaveAttribute('data-art-bucket', size, { timeout: 60000 });
    await bucket('2');
    let loseAfter = LOSE_AFTER_UPLOADS;
    if (moment === 'on the last picture') {
      // One change without a loss tells how many uploads a change takes.
      const start = (await context(page)).uploads;
      await setDrawSize(page, 3);
      await bucket('4');
      loseAfter = (await context(page)).uploads - start;
      expect(loseAfter, 'one upload a picture').toBe(
        Number(await canvas.getAttribute('data-art-extra')),
      );
      await setDrawSize(page, 1);
      await bucket('2');
    }
    // As a phone does it: the context goes and the page is in the background in the same moment.
    // While it is there no time counts towards a new canvas, however slow the machine is.
    await page.evaluate((count) => {
      const state = (window as LossWindow).__contextLoss!;
      state.loseAtUpload = state.uploads + count;
      state.away = true;
    }, loseAfter);
    await setDrawSize(page, 3);
    await expect.poll(async () => (await context(page)).lost, { timeout: 60000 }).toBe(true);
    const { uploads } = await context(page);
    await canvas.evaluate((node) => (node.dataset.old = 'yes'));
    // Long enough for the remaining uploads, one a frame, or for the switch; and longer than the
    // 3 s after which a page in front gets a new canvas.
    await pageFrames(page, 60);
    await page.waitForTimeout(3500);
    expect((await context(page)).uploads, 'nothing is uploaded').toBe(uploads);
    await expect(canvas).toHaveAttribute('data-art-bucket', '2');

    await restoreContext(page);
    await comeBack(page);
    await bucket('4');
    await expect(canvas, 'the context came back').toHaveAttribute('data-old', 'yes');
    // Every picture of the bucket is uploaded again, those lost with the context included: going
    // on where it stopped would upload less than half of them.
    const extra = Number(await canvas.getAttribute('data-art-extra'));
    expect(extra).toBeGreaterThan(LOSE_AFTER_UPLOADS);
    expect((await context(page)).uploads - uploads).toBeGreaterThanOrEqual(extra);
    expect(errors).toEqual([]);
  });

test(`an artwork change is finished on the new canvas when the context does not come back`, async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors = watchForErrors(page);
  await openGame(page);
  await startNewGame(page);
  await watchContext(page);
  const canvas = page.locator('.game-canvas canvas:not(.frozen-picture)');
  await expect(canvas).toHaveAttribute('data-art-bucket', '2', { timeout: 60000 });
  await canvas.evaluate((node) => (node.dataset.old = 'yes'));
  // Uploads of any context made from now on: the watched one keeps its own count.
  await page.evaluate((count) => {
    const state = (window as LossWindow).__contextLoss!,
      mipmaps = WebGL2RenderingContext.prototype.generateMipmap;
    WebGL2RenderingContext.prototype.generateMipmap = function (target) {
      state.fresh++;
      mipmaps.call(this, target);
    };
    state.loseAtUpload = state.uploads + count;
  }, LOSE_AFTER_UPLOADS);
  await setDrawSize(page, 3);
  await expect.poll(async () => (await context(page)).lost, { timeout: 60000 }).toBe(true);
  await expect(canvas).not.toHaveAttribute('data-old', 'yes', { timeout: 60000 });
  await expect(canvas).toHaveAttribute('data-art-bucket', '4', { timeout: 60000 });
  const extra = Number(await canvas.getAttribute('data-art-extra'));
  expect(extra).toBeGreaterThan(LOSE_AFTER_UPLOADS);
  // The new canvas has all of them.
  expect(
    await page.evaluate(() => (window as LossWindow).__contextLoss!.fresh),
  ).toBeGreaterThanOrEqual(extra);
  expect(errors).toEqual([]);
});
