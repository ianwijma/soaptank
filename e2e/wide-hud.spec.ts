import { expect, test, type Page } from '@playwright/test';
import { ARTWORK_BUCKETS } from '../src/game/render/sharpness';
import { useClassicLook, watchForPageErrors } from './helpers/journey/app';
import {
  beginRun,
  boxOf,
  centre,
  DEVICES,
  drawSizeOf,
  expectNear,
  gameScaleOf,
  grown,
  insideOf,
  layoutOf,
  paintedHud,
  waitForHud,
  withWorld,
} from './helpers/wide-window';

// The HUD follows the window's view (docs/v2-plan.md, section 6, workstream A): every group sits in
// its corner of the window whatever the window's shape, and its DOM hit area is on the drawn piece.
// The minimap's outline is 5 wide, so its paint reaches this far past its rectangle.
const MAP_STROKE = 2.5;

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });
// The sharpness check reads the textures of the player's classic pictures (`data-art-density`); the
// new look draws the tank as shapes, with none.
test.beforeEach(({ page }) => useClassicLook(page));

for (const device of DEVICES) {
  const { width, height } = device,
    drawSize = drawSizeOf(device),
    scale = gameScaleOf(device),
    expected = layoutOf(device);
  for (const ratio of [1, 2]) {
    test.describe(`${device.name} at pixel ratio ${ratio}`, () => {
      test.use({
        viewport: { width, height },
        isMobile: device.phone,
        hasTouch: device.phone,
        deviceScaleFactor: ratio,
      });

      // One run serves both checks of a window shape (a start costs more than the checks do): the
      // picture's first, because the HUD's ends with a pause.
      const hudChecks = async (page: Page, errors: string[]) => {
        const hud = await paintedHud(page);
        const { rects } = expected,
          view = { x: 0, y: 0, width: width / scale, height: height / scale };

        // Drawn where the layout puts them (the data places them in the 550x450 layout).
        expectNear(hud.minimap, grown(rects.minimap, MAP_STROKE), 'minimap');
        expectNear(hud.bars, rects.bars, 'bars');
        expect(Math.abs(hud.weapons!.x - rects.weapons.x), 'weapon panel left').toBeLessThan(1.5);
        expect(Math.abs(hud.weapons!.y - rects.weapons.y), 'weapon panel top').toBeLessThan(1.5);
        expect(
          Math.abs(hud.weapons!.width - rects.weapons.width),
          'weapon panel width',
        ).toBeLessThan(1.5);
        // Inside the window: the HUD stays inside the view.
        for (const [name, rect] of Object.entries(hud))
          expect(insideOf(rect!, view, 1), `${name} ${JSON.stringify(rect)} inside the view`).toBe(
            true,
          );

        // The corners (the layout's own words): the map top left, the weapons top right.
        expect(hud.minimap!.x + hud.minimap!.width / 2).toBeLessThan(view.width / 2);
        expect(hud.minimap!.y + hud.minimap!.height / 2).toBeLessThan(view.height / 2);
        expect(hud.weapons!.x + hud.weapons!.width / 2).toBeGreaterThan(view.width / 2);
        expect(hud.weapons!.y + hud.weapons!.height / 2).toBeLessThan(view.height / 2);
        if (expected.slide === 'bottom') {
          expect(hud.bars!.y + hud.bars!.height / 2).toBeGreaterThan(view.height / 2);
          expect(view.height - (hud.bars!.y + hud.bars!.height)).toBeLessThanOrEqual(11.5);
        } else {
          // A wide phone: top centre, between the minimap and the weapon panel.
          expect(hud.bars!.y).toBeLessThan(view.height / 4);
          expect(Math.abs(hud.bars!.x + hud.bars!.width / 2 - view.width / 2)).toBeLessThan(1.5);
        }
        if (device.name.startsWith('1920')) expect(expected.slide).toBe('bottom');
        if (device.name.startsWith('390')) {
          expect(expected.slide).toBe('bottom');
          // At the fitted width: the panel as wide as the layout gives a 390 wide phone at draw size 1.
          expect(hud.bars!.width).toBeCloseTo(expected.barsWidth, 0);
        }
        if (device.name.startsWith('844')) expect(expected.slide).toBe('top');
        expect(drawSize).toBe(device.phone ? 1 : 2);

        // The DOM overlays are on the drawn pieces, to the half pixel: the pause button at its
        // layout rectangle, the map button on the minimap's corner.
        const pause = await boxOf(page, '.pause-hit'),
          map = await boxOf(page, '.map-hit');
        expect(Math.abs(pause.x - rects.pause.x * scale), 'pause left').toBeLessThanOrEqual(1);
        expect(Math.abs(pause.y - rects.pause.y * scale), 'pause top').toBeLessThanOrEqual(1);
        expect(Math.abs(pause.width - rects.pause.width * scale)).toBeLessThanOrEqual(1);
        expect(Math.abs(map.x - rects.minimap.x * scale), 'map button left').toBeLessThanOrEqual(1);
        expect(Math.abs(map.y - rects.minimap.y * scale), 'map button top').toBeLessThanOrEqual(1);
        // The pause button is in the window's bottom right, the map button in the top left.
        expect(pause.x + pause.width / 2).toBeGreaterThan(width / 2);
        expect(pause.y + pause.height / 2).toBeGreaterThan(height / 2);
        expect(map.x).toBeLessThan(width / 2);
        expect(map.y).toBeLessThan(height / 2);
        // A hit area is on the drawn minimap: its rectangle is inside the drawn one.
        expect(
          insideOf(
            {
              x: map.x / scale,
              y: map.y / scale,
              width: map.width / scale,
              height: map.height / scale,
            },
            grown(hud.minimap!, 1),
          ),
          'map button on the drawn minimap',
        ).toBe(true);

        // Clicking the map button's drawn place cycles the map.
        const mapText = () => page.locator('#map-description').textContent();
        const before = await mapText();
        await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
        await expect.poll(mapText).not.toBe(before);
        await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
        await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
        await expect.poll(mapText).toBe(before);
        // Clicking the pause button's drawn place pauses.
        await page.mouse.click(...centre(pause));
        const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
        await expect(paused).toBeVisible();
        expect(await withWorld(page, (world) => world.mode)).toBe('paused');
        expect(errors).toEqual([]);
      };

      const pictureChecks = async (page: Page, errors: string[]) => {
        const canvas = page.locator('.game-canvas canvas'),
          visibleWidth = width / scale,
          visibleHeight = height / scale;
        // The canvas size matches the window, to the pixel.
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
            density: Number(el.dataset.artDensity),
            ratio: window.devicePixelRatio,
          };
        });
        expect(shown.left).toBe(0);
        expect(shown.top).toBe(0);
        expect(Math.abs(shown.width - width)).toBeLessThanOrEqual(0.01);
        expect(Math.abs(shown.height - height)).toBeLessThanOrEqual(0.01);
        expect(shown.ratio).toBe(ratio);
        // The backing store is at least the device pixels shown (or the GPU's limit, below
        // which the picture is as sharp as the GPU allows): never a stretched picture.
        const wanted = Math.round(visibleWidth * scale * ratio);
        expect(shown.backingWidth).toBeLessThanOrEqual(Math.ceil(wanted * 2));
        expect(
          Math.abs(shown.backingWidth / shown.backingHeight - width / height),
          'the backing store has the window shape',
        ).toBeLessThan(0.02);
        expect(shown.backingWidth).toBeGreaterThanOrEqual(Math.min(wanted, 4096) - 1);
        // The world is told the visible area it is drawn in.
        const area = await withWorld(page, (world) => world.viewArea);
        expect(Math.abs(area.width - visibleWidth)).toBeLessThan(0.01);
        expect(Math.abs(area.height - visibleHeight)).toBeLessThan(0.01);
        // Artwork is drawn at least as large as it is shown: picture texels per stage pixel
        // against device pixels per stage pixel (the part's own scale is in the density). The game
        // starts on the base copy and changes to the bucket the screen needs after a short
        // settling and the background work, so wait for that bucket as `art-buckets.spec.ts` does:
        // the smallest one at least the canvas resolution (the backing store per stage pixel).
        const resolution = shown.backingWidth / visibleWidth,
          wantedBucket =
            ARTWORK_BUCKETS.find((bucket) => bucket >= resolution - 1e-6) ??
            ARTWORK_BUCKETS[ARTWORK_BUCKETS.length - 1];
        await expect
          .poll(
            () => canvas.evaluate((node) => Number((node as HTMLCanvasElement).dataset.artBucket)),
            { timeout: 60000, message: `the bucket for resolution ${resolution}` },
          )
          .toBe(wantedBucket);
        await expect
          .poll(
            () => canvas.evaluate((node) => Number((node as HTMLCanvasElement).dataset.artDensity)),
            { timeout: 30000 },
          )
          .toBeGreaterThan(0);
        const density = await canvas.evaluate((node) =>
          Number((node as HTMLCanvasElement).dataset.artDensity),
        );
        // At least the device pixels per stage pixel, or the largest bucket if that is more.
        const shownPixels = scale * ratio;
        expect(
          density,
          `texels per stage pixel against ${shownPixels} device pixels per stage pixel (bucket ${wantedBucket}, resolution ${resolution})`,
        ).toBeGreaterThanOrEqual(
          Math.min(shownPixels, ARTWORK_BUCKETS[ARTWORK_BUCKETS.length - 1]) - 0.01,
        );
        // The HUD stays inside the view.
        const hud = await paintedHud(page);
        for (const [name, rect] of Object.entries(hud))
          if (rect)
            expect(
              insideOf(rect, { x: 0, y: 0, width: visibleWidth, height: visibleHeight }, 1),
              `${name} inside the view`,
            ).toBe(true);
        expect(errors).toEqual([]);
      };

      test('the picture is the window, drawn at least as sharp as shown; the HUD groups are in their corners of the window, inside it, and their hit areas coincide', async ({
        page,
      }) => {
        test.setTimeout(180000);
        const errors = watchForPageErrors(page);
        await beginRun(page);
        await waitForHud(page);
        await test.step('the picture is the window, drawn at least as sharp as shown', () =>
          pictureChecks(page, errors));
        await test.step('the HUD groups are in their corners of the window, inside it, and their hit areas coincide', () =>
          hudChecks(page, errors));
      });
    });
  }
}

// The box's place is whole pixels (the stylesheet rounds it), and the canvas, the HUD and the
// overlays all use that very place: an odd window does not put anything on half a pixel.
test.describe('1921x1081 at pixel ratio 1: the rounded origin', () => {
  test.use({ viewport: { width: 1921, height: 1081 }, deviceScaleFactor: 1 });
  test('the canvas starts at the window edge and static pieces are on whole pixels', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = watchForPageErrors(page);
    await beginRun(page);
    const hud = await waitForHud(page);
    const space = await boxOf(page, '.stage-space');
    // The box is at whole CSS pixels, as the stylesheet rounds it.
    expect(space.x).toBe(Math.round(space.x));
    expect(space.y).toBe(Math.round(space.y));
    expect(space.x).toBe(Math.floor(1921 / 2 - 275 * 2 + 0.01));
    const canvas = await boxOf(page, '.game-canvas canvas');
    expect([canvas.x, canvas.y]).toEqual([0, 0]);
    expect(canvas.width).toBe(1921);
    expect(canvas.height).toBe(1081);
    // The pieces that sit on whole stage pixels are on whole device pixels (the pause button is
    // DOM, the minimap's left and top are Pixi): a half-pixel origin would blur both.
    const layout = layoutOf({ width: 1921, height: 1081, phone: false });
    const pause = await boxOf(page, '.pause-hit');
    expect(pause.x).toBe(Math.round(pause.x));
    expect(pause.y).toBe(Math.round(pause.y));
    expect(Math.abs(pause.x - layout.rects.pause.x * 2)).toBeLessThan(0.51);
    for (const value of [hud.minimap!.x + MAP_STROKE, hud.minimap!.y + MAP_STROKE])
      expect(Math.abs(value * 2 - Math.round(value * 2)), `minimap edge ${value}`).toBeLessThan(
        0.02,
      );
    expect(errors).toEqual([]);
  });
});
