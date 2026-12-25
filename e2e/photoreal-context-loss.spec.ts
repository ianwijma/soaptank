import { expect, test, type Page } from '@playwright/test';
import { gamePicture, pictureWithoutTank } from './helpers/game-picture';
import { watchForPageErrors } from './helpers/journey/app';
import { enterRunFromLanding, useRealRenderer } from './helpers/photoreal';
import { withWorld } from './helpers/wide-window';

test.beforeEach(({ page }) => useRealRenderer(page));

// The photoreal look after a lost and restored graphics context: the whole picture comes back (no
// black reef pieces), at once and not gun by gun, and the run stands still until it is there. The
// first loss is repaired on the same canvas, one soon after it on a new one (`render/repair`).

type Seen = typeof window & {
  __loss: {
    extension?: WEBGL_lose_context;
    world: { stats: { frames: number } };
    /** The world's frames when the frozen copy went: the picture was whole again. */
    shownAt: number | null;
    /** Whether the layer was still being attached when the context was taken a second time. */
    underWay?: boolean;
  };
};

async function watchContext(page: Page) {
  await withWorld(page, (world) => {
    const seen: Seen['__loss'] = {
      world: world as unknown as Seen['__loss']['world'],
      shownAt: null,
    };
    (window as unknown as Seen).__loss = seen;
    let held = false;
    new MutationObserver(() => {
      const still = !!document.querySelector('.frozen-picture');
      if (held && !still) seen.shownAt = seen.world.stats.frames;
      held = still;
    }).observe(document.querySelector('.game-canvas')!, { childList: true });
  });
}

const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as Seen).__loss.world.stats.frames);

/**
 * Loses the context and, after a while without it, gives it back; returns the held frame count.
 * With `again`, it goes once more while the layer is still being attached after that restore.
 */
async function loseAndRestore(page: Page, again = false) {
  await page.evaluate((again) => {
    const seen = (window as unknown as Seen).__loss,
      canvas = document.querySelector<HTMLCanvasElement>('.game-canvas canvas')!;
    seen.shownAt = null;
    seen.extension = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    if (again)
      // Added after the game's own listener: step A is under way when this one runs.
      canvas.addEventListener(
        'webglcontextrestored',
        () => {
          seen.underWay = canvas.style.opacity === '0';
          seen.extension!.loseContext();
          setTimeout(() => seen.extension!.restoreContext(), 300);
        },
        { once: true },
      );
    seen.extension.loseContext();
  }, again);
  await page.waitForTimeout(500);
  const held = await frames(page);
  await page.waitForTimeout(500);
  expect(await frames(page), 'the world stands still without its context').toBe(held);
  await page.evaluate(() => (window as unknown as Seen).__loss.extension!.restoreContext());
  await page.waitForFunction(() => (window as unknown as Seen).__loss.shownAt !== null, null, {
    timeout: 60000,
  });
  expect(
    await page.evaluate(() => (window as unknown as Seen).__loss.shownAt),
    'the run waited for the whole picture',
  ).toBe(held);
  return held;
}

/**
 * The share of near-black pixels of a picture, and of pixels clearly unlike those of `before`.
 * `tank`: in each of the two, the pixels in the centre, where the camera keeps the player, that
 * differ clearly from `bare`, the picture without the player's tank.
 */
const compare = (page: Page, before: Buffer, after: Buffer, bare: Buffer) =>
  page.evaluate(
    async (pngs) => {
      const images = await Promise.all(
        pngs.map(async (png) => {
          const image = await createImageBitmap(
            new Blob([new Uint8Array(png)], { type: 'image/png' }),
          );
          const drawing = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
          drawing.drawImage(image, 0, 0);
          return drawing.getImageData(0, 0, image.width, image.height);
        }),
      );
      const { width, height } = images[0]!,
        [then, now, without] = images.map((image) => image.data),
        tank = { before: 0, after: 0 };
      let darkBefore = 0,
        darkAfter = 0,
        changed = 0;
      const black = (d: Uint8ClampedArray, i: number) =>
        d[i]! < 45 && d[i + 1]! < 45 && d[i + 2]! < 45;
      for (let i = 0; i < now!.length; i += 4) {
        if (black(then!, i)) darkBefore++;
        if (black(now!, i)) darkAfter++;
        if ([0, 1, 2].some((c) => Math.abs(now![i + c]! - then![i + c]!) > 32)) changed++;
        const x = (i / 4) % width,
          y = Math.floor(i / 4 / width);
        if (Math.abs(x - width / 2) >= 48 || Math.abs(y - height / 2) >= 48) continue;
        const differs = (d: Uint8ClampedArray) =>
          [0, 1, 2].some((c) => Math.abs(d[i + c]! - without![i + c]!) > 32);
        if (differs(then!)) tank.before++;
        if (differs(now!)) tank.after++;
      }
      const pixels = now!.length / 4;
      return { moreDark: (darkAfter - darkBefore) / pixels, changed: changed / pixels, tank };
    },
    [[...before], [...after], [...bare]],
  );

/** The tank is only a few percent of the picture: it is looked for on its own, against `bare`. */
async function expectSamePicture(page: Page, before: Buffer, bare: Buffer) {
  const difference = await compare(page, before, await gamePicture(page), bare);
  expect(difference.moreDark, 'no black pieces').toBeLessThan(0.01);
  expect(difference.changed, 'the same picture is back').toBeLessThan(0.03);
  expect(difference.tank.before, 'the tank is in the picture').toBeGreaterThan(100);
  expect(difference.tank.after, 'the tank is back in it').toBeGreaterThan(
    difference.tank.before / 2,
  );
}

test('the photoreal picture comes back whole after a lost graphics context', async ({ page }) => {
  test.setTimeout(180000);
  const errors = watchForPageErrors(page);
  page.on('console', (message) => {
    const text = message.text();
    // A renderer taken down on a lost context asks to release it once more: said, and harmless.
    if (/loseContext: context already lost/.test(text)) return;
    if (message.type() === 'error' || /INVALID_|does not belong/.test(text)) errors.push(text);
  });
  await page.setViewportSize({ width: 600, height: 400 });
  await enterRunFromLanding(page, '/');
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 30000 })
    .toBe(true);
  // The reef comes in and the flash that opens a run fades.
  await page.waitForTimeout(4000);
  await watchContext(page);
  // Taken in play, and used for the paused pictures too: a paused world runs no frames.
  const bare = await pictureWithoutTank(page);

  // Playing, twice: the recovery must work again after a recovery.
  for (let round = 0; round < 2; round++) {
    const before = await gamePicture(page);
    const held = await loseAndRestore(page);
    await expect.poll(() => frames(page), { message: 'play goes on' }).toBeGreaterThan(held);
    await expectSamePicture(page, before, bare);
  }

  // Paused, where the picture is otherwise left as it is.
  await page.keyboard.press('Escape');
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await expect(paused).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(1000);
  const before = await gamePicture(page),
    stood = await frames(page);
  expect(await loseAndRestore(page)).toBe(stood);
  await expectSamePicture(page, before, bare);

  // Lost AGAIN while step A is still attaching. Step A is only the first try of a pace, and the pace
  // starts over after 60 s of good drawing: the page's clock is put that far ahead.
  await page.evaluate(() => {
    const now = performance.now.bind(performance);
    performance.now = () => now() + 61000;
  });
  const canvas = page.locator('.game-canvas canvas:not(.frozen-picture)');
  await canvas.evaluate((node) => (node.dataset.again = 'yes'));
  expect(await loseAndRestore(page, true)).toBe(stood);
  // The step that was under way counts as failed: the next one makes a new renderer and canvas.
  await expect(canvas).not.toHaveAttribute('data-again', 'yes');
  expect(
    await page.evaluate(() => (window as unknown as Seen).__loss.underWay),
    'it went while the layer was being attached',
  ).toBe(true);
  await expectSamePicture(page, before, bare);
  await expect(paused).toBeVisible();
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
  expect(
    await withWorld(page, (world) => world === (window as unknown as Seen).__loss.world),
    'the same run goes on',
  ).toBe(true);
  expect(errors).toEqual([]);
});
