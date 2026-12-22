import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  LOADING_LOOK,
  LOADING_REEF_UPRIGHT,
  LOADING_REEF_WIDE,
} from '../src/components/loading-pictures';
import { defaultDrawSize } from '../src/game/core/draw-size';
import { stageScale } from '../src/game/core/view-geometry';
import { stageResolution } from '../src/game/render/sharpness';
import { openGame, useClassicLook, watchForPageErrors } from './helpers/journey/app';
import { startNewGame } from './helpers/journey/play';
import { waitForMainMenu } from './helpers/main-menu';

// The game view takes the window's shape (docs/v2-plan.md, section 6, workstream A, "Wide view"):
// in a run the picture reaches the window's edges and shows what fits at the draw size, and the
// start screen (the reef) and the menu show the background over the whole window, with no box in it.
// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });
// The gradient colours below are the classic look's.
test.beforeEach(({ page }) => useClassicLook(page));

const devices = [
  { name: '1920x1080', width: 1920, height: 1080, phone: false },
  { name: '2560x1080 ultrawide', width: 2560, height: 1080, phone: false },
  { name: '1366x768', width: 1366, height: 768, phone: false },
  { name: '600x400 small desktop window', width: 600, height: 400, phone: false },
  { name: '390x844 phone', width: 390, height: 844, phone: true },
  { name: '844x390 phone, landscape', width: 844, height: 390, phone: true },
];
const BOX = { width: 550, height: 450 };
// The colours of the background's gradient (src/game/data/main-background.json) and of the page
// behind the game (`body` in globals.css): the corners must be the first and not the second.
const TOP = [7, 163, 180];
const BOTTOM = [6, 61, 96];
const PAGE = [8, 23, 30];

type Rgb = number[];
/** The gradient's colour at CSS pixel row `y`, for a box of the stage's height centred in the window. */
function gradientAt(y: number, height: number, scale: number): Rgb {
  const top = (height - BOX.height * scale) / 2,
    t = Math.min(1, Math.max(0, (y - top) / (BOX.height * scale)));
  return TOP.map((from, channel) => from + (BOTTOM[channel] - from) * t);
}

/** RGBA of areas `[x, y, width, height]` (CSS pixels) of a PNG screenshot taken at CSS scale. */
async function readAreas(page: Page, png: Buffer, areas: number[][]) {
  return page.evaluate(
    async ({ png, areas }) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      image.close();
      return areas.map(([x, y, w, h]) => [...context.getImageData(x, y, w, h).data]);
    },
    { png: [...png], areas },
  );
}

/** Per-channel median of all the pixels of one area: a drifting particle or two do not count. */
function median(data: number[]): Rgb {
  const channels: number[][] = [[], [], []];
  for (let i = 0; i < data.length; i += 4)
    for (let c = 0; c < 3; c++) channels[c].push(data[i + c]);
  return channels.map((values) => values.sort((a, b) => a - b)[values.length >> 1]);
}
const distance = (a: Rgb, b: Rgb) => Math.max(...a.map((value, i) => Math.abs(value - b[i])));

async function screenshot(page: Page) {
  return page.screenshot({ type: 'png', scale: 'css' });
}

/**
 * Every corner of the window shows the background's colour there, not the page behind. In a run
 * the first field's disc (radius 424 stage pixels) can reach the corners of a window that sees
 * less than 840 by 590 stage pixels, and tints them: there a corner only has to be teal, not the
 * page's colour.
 */
async function expectCornersAreBackground(
  page: Page,
  width: number,
  height: number,
  scale: number,
  run = false,
  // The start screen's translucent bubbles (a few levels of lightening) may sit in a corner.
  tolerance = 9,
) {
  const size = 5,
    inset = 1,
    corners = [
      [inset, inset],
      [width - size - inset, inset],
      [inset, height - size - inset],
      [width - size - inset, height - size - inset],
    ];
  const areas = await readAreas(
    page,
    await screenshot(page),
    corners.map(([x, y]) => [x, y, size, size]),
  );
  areas.forEach((data, index) => {
    const colour = median(data),
      expected = gradientAt(corners[index][1] + size / 2, height, scale),
      covered = run && Math.hypot(width / 2, height / 2) / scale < 424;
    if (covered) expect(colour[2] - colour[0], `corner ${index} is ${colour}`).toBeGreaterThan(60);
    else
      expect(
        distance(colour, expected),
        `corner ${index} is ${colour}, not ${expected}`,
      ).toBeLessThan(tolerance);
    expect(distance(colour, PAGE), `corner ${index} is the page colour`).toBeGreaterThan(30);
  });
}

/**
 * The start screen is the loading screen: the reef over the whole window, with no box in it and no
 * page showing at an edge. The screen's box is the window, and every corner is the colour the reef
 * picture has there (as the screen draws it: cover-fitted, brighter and less saturated, with the dark
 * strip at the bottom), not the page behind. The reef itself is soft, so the match is loose.
 */
async function expectStartCornersAreReef(page: Page, width: number, height: number) {
  const box = await page.locator('.asset-gate').evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x, y, width, height };
  });
  expect(box.x).toBeCloseTo(0, 0);
  expect(box.y).toBeCloseTo(0, 0);
  expect(box.width).toBeCloseTo(width, 0);
  expect(box.height).toBeCloseTo(height, 0);

  // A square of 24 pixels per corner: the reef is cut a few pixels differently by the screen's
  // blur and its edge, so a smaller square could hold one dark spot the other does not.
  const size = 24,
    inset = 0,
    corners = [
      [inset, inset],
      [width - size - inset, inset],
      [inset, height - size - inset],
      [width - size - inset, height - size - inset],
    ];
  const { brightness, saturate, overlay } = LOADING_LOOK;
  const picture = await sharp(
    join(process.cwd(), 'public', width >= height ? LOADING_REEF_WIDE : LOADING_REEF_UPRIGHT),
  )
    // The screen lays the reef 8 pixels past every edge (so the blur has none), cover-fitted.
    .resize(width + 16, height + 16, { fit: 'cover' })
    .extract({ left: 8, top: 8, width, height })
    .removeAlpha()
    .raw()
    .toBuffer();
  const seen = await readAreas(
    page,
    await screenshot(page),
    corners.map(([x, y]) => [x, y, size, size]),
  );
  const stops = height <= 520 ? overlay.short : overlay.tall;
  corners.forEach(([x, y], index) => {
    // The picture's mean colour in the corner's square.
    const mean = [0, 0, 0];
    for (let row = y; row < y + size; row++)
      for (let column = x; column < x + size; column++)
        for (let c = 0; c < 3; c++)
          mean[c] += picture[(row * width + column) * 3 + c] / (size * size);
    // CSS brightness() and saturate(), then the overlay's share of its colour at this height.
    const [r, g, b] = mean;
    const matrix = [
      [0.213 + 0.787 * saturate, 0.715 - 0.715 * saturate, 0.072 - 0.072 * saturate],
      [0.213 - 0.213 * saturate, 0.715 + 0.285 * saturate, 0.072 - 0.072 * saturate],
      [0.213 - 0.213 * saturate, 0.715 - 0.715 * saturate, 0.072 + 0.928 * saturate],
    ];
    const share =
      overlay.alpha *
      Math.min(1, Math.max(0, ((y + size / 2) / height - stops.from) / (stops.to - stops.from)));
    const expected = matrix.map(
      (row, c) =>
        Math.min(255, brightness * (row[0] * r + row[1] * g + row[2] * b)) * (1 - share) +
        overlay.colour[c] * share,
    );
    const colour = [0, 1, 2].map((c) => {
      let sum = 0;
      for (let i = c; i < seen[index].length; i += 4) sum += seen[index][i];
      return Math.round(sum / (size * size));
    });
    expect(
      distance(colour, expected),
      `corner ${index} is ${colour}, the reef there is ${expected.map(Math.round)}`,
    ).toBeLessThan(40);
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

    test('the start screen, the menu and a run show the background in every corner', async ({
      page,
    }) => {
      const errors = watchForPageErrors(page);
      await page.goto('/');
      // The start screen now covers all loading (the files and the artwork).
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 60000 });
      await expectStartCornersAreReef(page, width, height);
      await page.getByRole('button', { name: 'Play' }).click();
      await waitForMainMenu(page);
      await expectCornersAreBackground(page, width, height, menuScale);
      await startNewGame(page);
      // The flash that opens a run has faded by then.
      await page.waitForTimeout(3500);
      await expectCornersAreBackground(page, width, height, gameScale, true);
      expect(errors).toEqual([]);
    });

    test('the game canvas is the window, drawn at the shown size, and the tank is at its centre', async ({
      page,
    }) => {
      const errors = watchForPageErrors(page);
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
      // The player's tank is at the window's centre: its two gold bubbles (the starter's guns)
      // are the only gold on the screen, and their centre is the window's.
      const patch = [
        Math.round(width / 2 - 60 * gameScale),
        Math.round(height / 2 - 60 * gameScale),
        Math.round(120 * gameScale),
        Math.round(120 * gameScale),
      ];
      await page.waitForTimeout(3500); // the flash that opens a run has faded
      const [pixels] = await readAreas(page, await screenshot(page), [patch]);
      let count = 0,
        sumX = 0,
        sumY = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
        if (r > 170 && g > 130 && b < 90) {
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
      // The gradient runs down the window, so two neighbours differ by its slope at most: 102
      // levels over the box's height, one device pixel apart. Particles are single pixels; the
      // median of a few lines across drops them. The title and the buttons are in the middle.
      const slope = Math.max(...TOP.map((value, i) => Math.abs(BOTTOM[i] - value))) / box.height;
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
