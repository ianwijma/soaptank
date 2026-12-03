import { expect, test, type Page } from '@playwright/test';
import { gamePicture } from './helpers/game-picture';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { playedFrames } from './helpers/journey/pilot';
import { startNewGame } from './helpers/journey/play';

// A phone takes the graphics context away from a tab in the background. The game stops drawing
// while it is gone, the run keeps its state, and the picture comes back with the context.
test.describe.configure({ mode: 'parallel' });

type LossWindow = typeof window & {
  __contextLoss?: { extension: WEBGL_lose_context; draws: number; lost: boolean };
};

/** Hold on to the game canvas's loss extension and count the draw calls made on its context. */
async function watchContext(page: Page) {
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.game-canvas canvas')!;
    // Asking again for the context a canvas already has returns that same context.
    const gl = canvas.getContext('webgl2')!;
    // The extension cannot be asked for again while the context is lost: keep it.
    const state = {
      extension: gl.getExtension('WEBGL_lose_context')!,
      draws: 0,
      lost: false,
    };
    const elements = gl.drawElements.bind(gl),
      arrays = gl.drawArrays.bind(gl);
    gl.drawElements = (...args) => {
      state.draws++;
      elements(...args);
    };
    gl.drawArrays = (...args) => {
      state.draws++;
      arrays(...args);
    };
    canvas.addEventListener('webglcontextlost', () => (state.lost = true));
    canvas.addEventListener('webglcontextrestored', () => (state.lost = false));
    (window as LossWindow).__contextLoss = state;
  });
}

const lost = (page: Page) => page.evaluate(() => (window as LossWindow).__contextLoss!.lost);
const draws = (page: Page) => page.evaluate(() => (window as LossWindow).__contextLoss!.draws);

async function loseContext(page: Page) {
  await page.evaluate(() => (window as LossWindow).__contextLoss!.extension.loseContext());
  await expect.poll(() => lost(page)).toBe(true);
}

async function restoreContext(page: Page) {
  await page.evaluate(() => (window as LossWindow).__contextLoss!.extension.restoreContext());
  await expect.poll(() => lost(page)).toBe(false);
}

/** Errors the page threw, and WebGL's complaints about objects of the old context. */
function watchForErrors(page: Page) {
  const errors = watchForPageErrors(page);
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' || /INVALID_|does not belong/.test(text)) errors.push(text);
  });
  return errors;
}

/** Animation frames of the page, so that "nothing was drawn" is watched over real frames. */
const pageFrames = (page: Page, count: number) =>
  page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
  }, count);

test(`a run stops drawing without its graphics context, keeps going and draws again`, async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors = watchForErrors(page);
  await openGame(page);
  await startNewGame(page);
  await watchContext(page);
  await expect.poll(() => draws(page)).toBeGreaterThan(0);
  const run = await playedFrames(page);

  // Twice: the recovery must work again after a recovery.
  for (let round = 0; round < 2; round++) {
    await loseContext(page);
    const drawn = await draws(page),
      before = await playedFrames(page);
    await pageFrames(page, 20);
    expect(await draws(page), 'nothing is drawn while the context is lost').toBe(drawn);
    await expect
      .poll(async () => (await playedFrames(page)).frames, { message: 'the rules keep stepping' })
      .toBeGreaterThan(before.frames);

    await restoreContext(page);
    await expect.poll(() => draws(page)).toBeGreaterThan(drawn);
    expect((await playedFrames(page)).run, 'the same run goes on').toBe(run.run);
  }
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
  await page.getByRole('button', { name: 'Pause game' }).click();
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await expect(paused).toBeVisible();
  await pageFrames(page, 5);
  const before = await gamePicture(page),
    frames = await playedFrames(page);

  await loseContext(page);
  await pageFrames(page, 5);
  expect((await gamePicture(page)).equals(before), 'the lost canvas shows no picture').toBe(false);

  // A held picture is otherwise left on the canvas as it is, and the canvas comes back empty.
  await restoreContext(page);
  await expect.poll(async () => (await gamePicture(page)).equals(before)).toBe(true);
  expect(await playedFrames(page), 'the paused run is as it was').toEqual(frames);

  await paused.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(paused).toHaveCount(0);
  await expect
    .poll(async () => (await playedFrames(page)).frames, { message: 'play goes on' })
    .toBeGreaterThan(frames.frames);
  expect(errors).toEqual([]);
});
