import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import { continueWithSavedAvatars, pauseGame, startNewGame } from './helpers/journey/play';
import { setStageScale } from './helpers/stage-scale';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import type { TankDesign } from '../src/game/core/types';
import { RESOLUTION_STEP } from '../src/game/render/sharpness';

// The tank pictures of the upgrade menu and the portrait, and the captions in the game's scene,
// are rasterised at the size they are shown at.
const avatars: TankDesign[] = JSON.parse(
  readFileSync('src/game/data/tanks.json', 'utf8'),
).avatar_defaults;

/** The backing width of a canvas and the device pixels its width takes on screen. */
const sizes = (canvas: Locator) =>
  canvas.evaluate((node) => ({
    backing: (node as HTMLCanvasElement).width,
    shown: node.getBoundingClientRect().width * window.devicePixelRatio,
    stage: (node as HTMLElement).offsetWidth || 550,
  }));

async function expectSharp(canvas: Locator, floor = 2) {
  await expect
    .poll(async () => {
      const { backing, shown, stage } = await sizes(canvas);
      // Never below the base of 2, otherwise at least what is shown and at most one step above.
      const most = Math.max(shown + RESOLUTION_STEP * stage, floor * stage) + 1;
      return backing >= shown - 1 && backing <= most;
    })
    .toBe(true);
}

/** Change the device scale of a running page; the window changes with it, so the page notices. */
async function deviceScale(cdp: CDPSession, page: Page, scale: number) {
  const { width, height } = page.viewportSize()!;
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: width + 2,
    height: height + 2,
    deviceScaleFactor: scale,
    mobile: false,
  });
}

for (const [from, to] of [
  [1, 2],
  [2, 1],
])
  test.describe(`from device scale ${from}`, () => {
    test.use({ deviceScaleFactor: from });

    test(`the upgrade menu's tank pictures follow the shown size`, async ({ page }) => {
      test.slow();
      const errors = watchForPageErrors(page);
      await openGame(page);
      await page.evaluate(
        (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
        {
          version: 1,
          creatorHelpSeen: true,
          tankViewerHelpSeen: true,
          secondaryHelpSeen: true,
          tanks: [],
          achievements: [],
          nextTankId: 10000001,
          settings: DEFAULT_SETTINGS,
          progression: [avatars[0], avatars.find((t) => t.name === 'Sturdy')!, avatars[0]],
        },
      );
      await reloadGame(page);
      await setStageScale(page, 2);
      await continueWithSavedAvatars(page);
      await page.locator('.game-canvas').focus();
      await visitAdjacentFieldAndReturn(page);
      await page.getByRole('button', { name: 'Edit your tank', exact: true }).click();
      const art = page.locator('.upgrade-tank-art').first();
      await expect(art).toHaveAttribute('data-upgrade-ready', 'true');
      await expectSharp(art);
      expect((await sizes(art)).backing).toBe(550 * 2 * from);
      await deviceScale(await page.context().newCDPSession(page), page, to);
      await expect.poll(async () => (await sizes(art)).backing).toBe(550 * 2 * to);
      await expectSharp(art);
      expect(errors).toEqual([]);
    });

    test(`the portrait and the captions follow the shown size`, async ({ page }) => {
      test.slow();
      const errors = watchForPageErrors(page);
      await openGame(page);
      await setStageScale(page, 2);
      await startNewGame(page);
      const game = page.locator('.game-canvas canvas');
      const captions = async () =>
        game.evaluate((node) => ({
          text: Number((node as HTMLCanvasElement).dataset.artText),
          canvas: (node as HTMLCanvasElement).width / 550,
        }));
      const expectCaptions = (resolution: number) =>
        expect
          .poll(async () => {
            const { text, canvas } = await captions();
            return canvas === resolution && text >= canvas;
          })
          .toBe(true);
      await expectCaptions(2 * from);
      await pauseGame(page);
      await page.getByRole('button', { name: 'Tank info', exact: true }).click();
      const portrait = page.locator('.tank-portrait canvas');
      await expect(portrait).toBeVisible();
      await expectSharp(portrait);
      expect((await sizes(portrait)).backing).toBe(550 * 2 * from);
      await deviceScale(await page.context().newCDPSession(page), page, to);
      await expect.poll(async () => (await sizes(portrait)).backing).toBe(550 * 2 * to);
      await expectSharp(portrait);
      expect(errors).toEqual([]);
    });
  });

test('the captions are rasterised for the camera zoom', async ({ page }) => {
  test.slow();
  const errors = watchForPageErrors(page);
  await openGame(page);
  await page.evaluate(
    (profile) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(profile)),
    {
      version: 1,
      creatorHelpSeen: true,
      tankViewerHelpSeen: true,
      secondaryHelpSeen: true,
      tanks: [],
      achievements: [],
      nextTankId: 10000001,
      settings: { ...DEFAULT_SETTINGS, zoom: 1.5 },
    },
  );
  await reloadGame(page);
  await setStageScale(page, 2);
  await startNewGame(page);
  await expect(page.locator('.game-canvas canvas')).toHaveAttribute('data-art-text', '3');
  expect(errors).toEqual([]);
});
