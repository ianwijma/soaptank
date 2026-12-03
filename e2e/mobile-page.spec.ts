import { expect, test, type Page } from '@playwright/test';
import type { Insets } from '../src/game/core/hud-layout';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { beginRun, paintedHud } from './helpers/wide-window';

// The page on a phone (docs/v2-plan.md, section 6, workstream B, "Mobile page behavior"): it fills
// the whole screen, keeps content out of the safe-area insets, and no gesture on the stage scrolls
// or zooms it.

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

interface Phone {
  name: string;
  width: number;
  height: number;
  insets: Insets;
}
const PHONES: Phone[] = [
  {
    name: 'portrait',
    width: 390,
    height: 844,
    insets: { top: 47, right: 0, bottom: 34, left: 0 },
  },
  {
    name: 'landscape',
    width: 844,
    height: 390,
    insets: { top: 0, right: 47, bottom: 21, left: 47 },
  },
];

/** Makes `env(safe-area-inset-*)` report a notched phone's insets. */
async function emulateInsets(page: Page, insets: Insets) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
}

async function expectInSafeArea(page: Page, selector: string, { width, height, insets }: Phone) {
  const box = (await page.locator(selector).boundingBox())!;
  expect(box.x, `${selector} left`).toBeGreaterThanOrEqual(insets.left - 0.5);
  expect(box.y, `${selector} top`).toBeGreaterThanOrEqual(insets.top - 0.5);
  expect(box.x + box.width, `${selector} right`).toBeLessThanOrEqual(width - insets.right + 0.5);
  expect(box.y + box.height, `${selector} bottom`).toBeLessThanOrEqual(
    height - insets.bottom + 0.5,
  );
}

/** A two-finger spread, then a one-finger drag, in the middle of the screen. */
async function pinchAndDrag(page: Page, { width, height }: Phone) {
  // Raw touch events: Chromium runs its own gesture recognition on them.
  const session = await page.context().newCDPSession(page),
    x = width / 2,
    y = height / 2;
  const move = async (from: [number, number][], to: [number, number][]) => {
    const at = (step: number) =>
      from.map(([fx, fy], id) => ({
        x: fx + ((to[id]![0] - fx) * step) / 10,
        y: fy + ((to[id]![1] - fy) * step) / 10,
        id,
      }));
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let step = 1; step <= 10; step++)
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step) });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await move(
    [
      [x - 20, y],
      [x + 20, y],
    ],
    [
      [x - 120, y],
      [x + 120, y],
    ],
  );
  await move([[x, y + 100]], [[x - 80, y - 100]]);
}

const pagePlace = (page: Page) =>
  page.evaluate(() => ({
    scale: window.visualViewport!.scale,
    x: window.visualViewport!.pageLeft,
    y: window.visualViewport!.pageTop,
  }));

for (const phone of PHONES) {
  const { width, height } = phone;
  test.describe(`phone, ${phone.name}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test('menu and game keep clear of the safe area and no gesture moves the page', async ({
      page,
    }) => {
      const errors = watchForPageErrors(page);
      await emulateInsets(page, phone.insets);
      await page.goto('/');
      await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
        'content',
        'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover',
      );
      await page.getByRole('button', { name: 'Play' }).click();
      await waitForMainMenu(page);
      // The page covers the whole screen; the 550x450 box and the version label stay clear.
      expect(await page.locator('.site-shell').boundingBox()).toEqual({
        x: 0,
        y: 0,
        width,
        height,
      });
      await expectInSafeArea(page, '.stage-space', phone);
      await expectInSafeArea(page, '.menu-version', phone);
      await expect(page.locator('.site-shell')).toHaveCSS('touch-action', 'none');

      await beginRun(page);
      await pinchAndDrag(page, phone);
      // A zoom or scroll would follow the touches by a few frames.
      await page.waitForTimeout(500);
      expect(await pagePlace(page)).toEqual({ scale: 1, x: 0, y: 0 });
      // The game canvas reaches the screen's edges, the HUD's corner pieces stay inside.
      const canvas = (await page.locator('.game-canvas canvas').boundingBox())!;
      expect(canvas.width).toBeCloseTo(width, 0);
      expect(canvas.height).toBeCloseTo(height, 0);
      await expect.poll(async () => (await paintedHud(page)).minimap).not.toBeNull();
      const { minimap } = await paintedHud(page);
      expect(minimap!.x).toBeGreaterThanOrEqual(phone.insets.left);
      expect(minimap!.y).toBeGreaterThanOrEqual(phone.insets.top);
      expect(errors).toEqual([]);
    });
  });
}
