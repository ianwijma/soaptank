import { expect, test, type Page } from '@playwright/test';
import { defaultDrawSize } from '../src/game/core/draw-size';
import { stageScale } from '../src/game/core/view-geometry';
import { stageResolution } from '../src/game/render/sharpness';
import { gamePicture, pictureWithoutTank } from './helpers/game-picture';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { startNewGame } from './helpers/journey/play';
import { waitForMainMenu } from './helpers/main-menu';
import { useRealRenderer } from './helpers/photoreal';
import { distance, readAreas, screenshot, type Rgb } from './helpers/read-areas';

// The game view takes the window's shape (docs/v2-plan.md, section 6, workstream A, "Wide view"):
// in a run the picture reaches the window's edges and shows what fits at the draw size, and the
// menu shows the background over the whole window, with no box in it. The start screen's reef is
// checked in the same windows on the shipped build (`shipped/start-screen.spec.ts`).
// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

const devices = [
  { name: '1920x1080', width: 1920, height: 1080, phone: false },
  { name: '2560x1080 ultrawide', width: 2560, height: 1080, phone: false },
  { name: '1366x768', width: 1366, height: 768, phone: false },
  { name: '600x400 small desktop window', width: 600, height: 400, phone: false },
  { name: '390x844 phone', width: 390, height: 844, phone: true },
  { name: '844x390 phone, landscape', width: 844, height: 390, phone: true },
];
// The colours of the page behind the game (`body` in globals.css), and of the page behind the canvas
// in `gamePicture`: neither may be in a corner.
const PAGE = [8, 23, 30];
const NOTHING = [0, 0, 0];
/** The water's steepest fall in a channel, in levels per window height (`dewdropPalette`, its stops). */
const WATER_FALL = 72;

/** Per-channel median of all the pixels of one area: a drifting particle or two do not count. */
function median(data: number[]): Rgb {
  const channels: number[][] = [[], [], []];
  for (let i = 0; i < data.length; i += 4)
    for (let c = 0; c < 3; c++) channels[c].push(data[i + c]);
  return channels.map((values) => values.sort((a, b) => a - b)[values.length >> 1]);
}

/** The corners of the window, as areas `[x, y, width, height]`. */
function cornersOf(width: number, height: number) {
  const size = 5,
    inset = 1;
  return [
    [inset, inset],
    [width - size - inset, inset],
    [inset, height - size - inset],
    [width - size - inset, height - size - inset],
  ].map(([x, y]) => [x, y, size, size]);
}

/** Every corner of the window shows what the menu's water has there, not the page behind. */
async function expectCornersAreWater(page: Page, width: number, height: number) {
  const corners = cornersOf(width, height),
    areas = await readAreas(page, await screenshot(page), corners);
  // The water's own canvas, read where each corner is.
  const water = await page.locator('.main-background canvas').evaluate((node, corners) => {
    const canvas = node as HTMLCanvasElement,
      rect = canvas.getBoundingClientRect(),
      across = canvas.width / rect.width,
      down = canvas.height / rect.height;
    return corners.map(([x, y, w, h]) => [
      ...canvas
        .getContext('2d')!
        .getImageData(
          Math.floor((x - rect.x) * across),
          Math.floor((y - rect.y) * down),
          Math.ceil(w * across),
          Math.ceil(h * down),
        ).data,
    ]);
  }, corners);
  areas.forEach((data, index) => {
    const colour = median(data),
      expected = median(water[index]);
    expect(
      distance(colour, expected),
      `corner ${index} is ${colour}, not ${expected}`,
    ).toBeLessThan(9);
    expect(distance(colour, PAGE), `corner ${index} is the page colour`).toBeGreaterThan(30);
  });
}

/** The game's own picture, with nothing behind it, reaches every corner of the window. */
async function expectPictureReachesCorners(page: Page, width: number, height: number) {
  const areas = await readAreas(page, await gamePicture(page, 'css'), cornersOf(width, height));
  areas.forEach((data, index) => {
    const colour = median(data);
    expect(distance(colour, NOTHING), `corner ${index} is ${colour}`).toBeGreaterThan(20);
  });
}

/** The world of the run on screen, read from the props the game screen was given (no debug global). */
function readWorld(page: Page) {
  return page.evaluate(() => {
    type Fiber = { memoizedProps?: { world?: unknown }; return?: Fiber };
    type World = {
      mode: string;
      player: { rotation: number };
      viewArea: { width: number; height: number };
    };
    const host = document.querySelector('.game-canvas');
    const key = host && Object.keys(host).find((name) => name.startsWith('__reactFiber$'));
    let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
    for (; fiber; fiber = fiber.return) {
      const world = fiber.memoizedProps?.world as World | undefined;
      if (world && 'mode' in world)
        return { mode: world.mode, rotation: world.player.rotation, area: world.viewArea };
    }
    return undefined;
  });
}

for (const device of devices) {
  const { width, height } = device,
    drawSize = defaultDrawSize({
      coarsePointer: device.phone,
      shortSide: Math.min(width, height),
    }),
    // The game is laid out at the draw size, every other screen at min(draw size, fit).
    gameScale = stageScale({ width, height, drawSize, game: true }),
    menuScale = stageScale({ width, height, drawSize, game: false }),
    ratio = device.phone ? 3 : 1;
  test.describe(device.name, () => {
    test.use({
      viewport: { width, height },
      isMobile: device.phone,
      hasTouch: device.phone,
      deviceScaleFactor: ratio,
    });

    test('the menu and a run show the background in every corner', async ({ page }) => {
      test.setTimeout(120000);
      const errors = watchForPageErrors(page);
      await useRealRenderer(page);
      await openGame(page);
      await expectCornersAreWater(page, width, height);
      await startNewGame(page);
      // The flash that opens a run has faded by then.
      await page.waitForTimeout(3500);
      await expectPictureReachesCorners(page, width, height);
      expect(errors).toEqual([]);
    });

    test('the game canvas is the window, drawn at the shown size, and the tank is at its centre', async ({
      page,
    }) => {
      test.setTimeout(120000);
      const errors = watchForPageErrors(page);
      await useRealRenderer(page);
      await openGame(page);
      await startNewGame(page);
      const canvas = page.locator('.game-canvas canvas');
      const visibleWidth = width / gameScale,
        visibleHeight = height / gameScale,
        resolution = stageResolution({
          cssScale: gameScale,
          devicePixelRatio: ratio,
          stageWidth: visibleWidth,
          stageHeight: visibleHeight,
          efficient: false,
        });
      // The scale reaches the renderer on a frame after the layout settles.
      await expect
        .poll(() => canvas.evaluate((node) => (node as HTMLCanvasElement).width), {
          timeout: 20000,
        })
        .toBeGreaterThanOrEqual(Math.round(visibleWidth * resolution) - 1);
      const shown = await canvas.evaluate((node) => {
        const rect = node.getBoundingClientRect(),
          el = node as HTMLCanvasElement;
        return {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          backingWidth: el.width,
          backingHeight: el.height,
          ratio: window.devicePixelRatio,
        };
      });
      expect(shown.ratio).toBe(ratio);
      // The canvas is the window.
      expect(Math.abs(shown.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(shown.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(shown.width - width)).toBeLessThanOrEqual(1);
      expect(Math.abs(shown.height - height)).toBeLessThanOrEqual(1);
      // Its backing store is the visible area at the resolution the rule gives: the device pixels
      // it takes, stepped up to a quarter.
      expect(Math.abs(shown.backingWidth - visibleWidth * resolution)).toBeLessThanOrEqual(1);
      expect(Math.abs(shown.backingHeight - visibleHeight * resolution)).toBeLessThanOrEqual(1);
      expect(shown.backingWidth).toBeGreaterThanOrEqual(shown.width * ratio - 1);
      // The world draws in the same view.
      const first = await readWorld(page);
      expect(first?.area.width).toBeCloseTo(visibleWidth, 6);
      expect(first?.area.height).toBeCloseTo(visibleHeight, 6);
      // The player's tank is at the window's centre: it is what differs round there from the
      // picture without it.
      const patch = [
        Math.round(width / 2 - 60 * gameScale),
        Math.round(height / 2 - 60 * gameScale),
        Math.round(120 * gameScale),
        Math.round(120 * gameScale),
      ];
      await page.waitForTimeout(3500); // the flash that opens a run has faded
      const [bare] = await readAreas(page, await pictureWithoutTank(page, 'css'), [patch]),
        [pixels] = await readAreas(page, await gamePicture(page, 'css'), [patch]);
      let count = 0,
        sumX = 0,
        sumY = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (distance(pixels.slice(i, i + 3), bare.slice(i, i + 3)) > 32) {
          const at = i / 4;
          sumX += patch[0] + (at % patch[2]);
          sumY += patch[1] + Math.floor(at / patch[2]);
          count++;
        }
      }
      expect(count).toBeGreaterThan(10);
      expect(Math.abs(sumX / count - width / 2)).toBeLessThan(12 * gameScale);
      expect(Math.abs(sumY / count - height / 2)).toBeLessThan(12 * gameScale);
      expect(errors).toEqual([]);
    });

    test('the tank aims where the pointer is, at any distance from the box', async ({ page }) => {
      const errors = watchForPageErrors(page);
      await openGame(page);
      await startNewGame(page);
      await expect.poll(() => readWorld(page).then((world) => world?.mode)).toBe('playing');
      // Points around the centre, none over a HUD control; farther than the 550x450 box where the
      // window is larger than it, which is the point: no aim limit.
      for (const [fx, fy] of [
        [0.3, -0.2],
        [-0.28, 0.17],
        [0.1, 0.3],
        [-0.12, -0.28],
      ]) {
        const dx = fx * width,
          dy = fy * height;
        await page.mouse.move(width / 2 + dx, height / 2 + dy);
        const expected = (Math.atan2(dy, dx) * 180) / Math.PI;
        await expect
          .poll(
            async () => {
              const rotation = (await readWorld(page))?.rotation ?? NaN;
              // Degrees apart on the circle (the wrap at 180 does not count).
              return Math.abs(((rotation - expected + 540) % 360) - 180);
            },
            { timeout: 15000, message: `facing ${expected} for the pointer at ${dx},${dy}` },
          )
          .toBeLessThan(2);
      }
      expect(errors).toEqual([]);
    });

    test('the stage changes scale cleanly when a run starts and ends, and the pointer follows', async ({
      page,
    }) => {
      const errors = watchForPageErrors(page);
      const stageWidth = () =>
        page.locator('.stage-space').evaluate((element) => element.getBoundingClientRect().width);
      // A frame that ever lays the stage out at the wrong scale for its screen is a failure: this
      // watches every animation frame for the screen that is up.
      await page.addInitScript(() => {
        const wrong: string[] = [];
        (window as unknown as { wrongScale: string[] }).wrongScale = wrong;
        const look = () => {
          requestAnimationFrame(look);
          const space = document.querySelector('.stage-space'),
            shell = document.querySelector('.site-shell');
          if (!space || !shell) return;
          const mode = shell.getAttribute('data-stage-scale'),
            game = !!document.querySelector('.game-canvas'),
            scale = space.getBoundingClientRect().width / 550;
          // The attribute follows the screen: a run on screen is laid out at the draw size.
          if ((mode === 'draw') !== game) wrong.push(`${mode} with game ${game}`);
          const draw = Number.parseFloat(getComputedStyle(shell).getPropertyValue('--draw-size'));
          if (mode === 'draw' && Math.abs(scale - draw) > 0.01) wrong.push(`scale ${scale}`);
          if (mode !== 'draw' && scale > draw + 0.01) wrong.push(`fixed screen at ${scale}`);
        };
        requestAnimationFrame(look);
      });
      await openGame(page);
      expect(Math.abs((await stageWidth()) - 550 * menuScale)).toBeLessThan(1);
      await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
      await page
        .getByRole('dialog', { name: 'Enemy sources' })
        .getByRole('button', { name: 'PLAY', exact: true })
        .click();
      await expect(page.locator('.game-canvas canvas')).toBeVisible();
      expect(Math.abs((await stageWidth()) - 550 * gameScale)).toBeLessThan(1);
      // The pause button sits at the box's corner, out of a small window's reach (the HUD on a
      // narrow view is the next step's), so the key pauses and the dialog's button is clicked.
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Main menu', exact: true }).dispatchEvent('click');
      await waitForMainMenu(page);
      expect(Math.abs((await stageWidth()) - 550 * menuScale)).toBeLessThan(1);
      // The pointer lands where it points on the menu again, and the way to a new run opens the
      // sources dialog.
      const press = async (name: string) => {
        const button = page.getByRole('button', { name, exact: true });
        await expect(button).toBeEnabled();
        const box = (await button.boundingBox())!;
        if (device.phone) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      };
      // The run left a save: the main button continues it, and New game under it asks first.
      await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
      await press('New game');
      await page
        .getByRole('dialog', { name: 'Start a new game?' })
        .getByRole('button', { name: 'NEW GAME', exact: true })
        // Waits until the menu behind has finished moving and the dialog takes presses.
        .click();
      await expect(page.getByRole('dialog', { name: 'Enemy sources' })).toBeVisible();
      expect(
        await page.evaluate(() => (window as unknown as { wrongScale: string[] }).wrongScale),
      ).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('nothing scrolls and the version label is in the window corner', async ({ page }) => {
      const errors = watchForPageErrors(page);
      await openGame(page);
      const label = page.locator('.menu-version');
      await expect(label).toBeVisible();
      const geometry = await page.evaluate(() => {
        const rect = document.querySelector('.menu-version')!.getBoundingClientRect(),
          root = document.documentElement;
        window.scrollTo(80, 80);
        return {
          right: window.innerWidth - rect.right,
          top: rect.top,
          scrollbar: window.innerWidth - root.clientWidth,
          overflowX: Math.max(root.scrollWidth, document.body.scrollWidth) - window.innerWidth,
          overflowY: Math.max(root.scrollHeight, document.body.scrollHeight) - window.innerHeight,
          scrolled: window.scrollX + window.scrollY,
        };
      });
      // 14 and 15 stage pixels from the corner: its old distances to the box's corner.
      expect(Math.abs(geometry.right - 14 * menuScale)).toBeLessThanOrEqual(1);
      expect(Math.abs(geometry.top - 15 * menuScale)).toBeLessThanOrEqual(1);
      expect(geometry.scrollbar).toBe(0);
      expect(geometry.overflowX).toBeLessThanOrEqual(0);
      expect(geometry.overflowY).toBeLessThanOrEqual(0);
      expect(geometry.scrolled).toBe(0);
      expect(errors).toEqual([]);
    });

    test('the menu background is one picture: no step where the old box was', async ({ page }) => {
      // Flaky: the colour sample across the right edge sometimes steps. To be fixed in
      // https://github.com/ianwijma/soaptank/issues/167
      test.fixme(true, 'flaky menu background edge sample, issue #167');
      const errors = watchForPageErrors(page);
      await openGame(page);
      // Let the drifting particles settle into a typical spread, then look at the picture.
      await page.waitForTimeout(1500);
      const box = await page.locator('.stage-space').evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return { left, top, width, height };
      });
      const png = await screenshot(page);
      // The gradient runs down the window, so two neighbours differ by its slope at most, one
      // device pixel apart. Particles are single pixels; the
      // median of a few lines across drops them. The title and the buttons are in the middle.
      const slope = WATER_FALL / height;
      const allowed = Math.ceil(slope) + 1;
      const lines: { name: string; area: number[]; along: 'x' | 'y' }[] = [];
      const pad = 16,
        span = 2 * pad + 1,
        lineY = Math.round(box.top + 0.9 * box.height),
        lineX = Math.round(box.left + 0.1 * box.width);
      // A horizontal line across the box's left and right edges, where the box has them.
      for (const [name, edge] of [
        ['left', box.left],
        ['right', box.left + box.width],
      ] as const)
        if (edge - pad >= 0 && edge + pad < width)
          lines.push({
            name: `across the ${name} edge`,
            area: [Math.round(edge) - pad, lineY - 2, span, 5],
            along: 'x',
          });
      // A vertical line across the top and bottom edges.
      for (const [name, edge] of [
        ['top', box.top],
        ['bottom', box.top + box.height],
      ] as const)
        if (edge - pad >= 0 && edge + pad < height)
          lines.push({
            name: `across the ${name} edge`,
            area: [lineX - 2, Math.round(edge) - pad, 5, span],
            along: 'y',
          });
      expect(lines.length).toBeGreaterThan(0);
      const data = await readAreas(
        page,
        png,
        lines.map((line) => line.area),
      );
      lines.forEach((line, index) => {
        const [, , w, h] = line.area,
          length = line.along === 'x' ? w : h,
          cross = line.along === 'x' ? h : w,
          samples: Rgb[] = [];
        for (let i = 0; i < length; i++) {
          const pixels: number[] = [];
          for (let j = 0; j < cross; j++) {
            const at = line.along === 'x' ? j * w + i : i * w + j;
            pixels.push(...data[index].slice(at * 4, at * 4 + 4));
          }
          samples.push(median(pixels));
        }
        for (let i = 1; i < samples.length; i++)
          expect(
            distance(samples[i], samples[i - 1]),
            `${line.name}, sample ${i} of the line (${line.along}): ${samples[i - 1]} then ${samples[i]}`,
          ).toBeLessThanOrEqual(allowed);
      });
      expect(errors).toEqual([]);
    });
  });
}
