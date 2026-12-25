import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  LOADING_LOOK,
  LOADING_REEF_UPRIGHT,
  LOADING_REEF_WIDE,
} from '../../src/components/loading-pictures';
import { watchForPageErrors } from '../helpers/journey/app';
import { distance, readAreas, screenshot } from '../helpers/read-areas';
import { expectHeld, holdStart } from '../helpers/start-screen';
import { boxOf, insideOf } from '../helpers/wide-window';

// The loading screen's pictures (decisions 278 and 289) in the windows of `wide-view.spec.ts` and on
// the phones of `mobile-page.spec.ts`. The test build shows no pictures there, so this is checked on
// the shipped build.
test.describe.configure({ mode: 'parallel' });

/**
 * The loading screen: the reef over the whole window, with no box in it and no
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

const windows = [
  { name: '1920x1080', width: 1920, height: 1080, phone: false },
  { name: '2560x1080 ultrawide', width: 2560, height: 1080, phone: false },
  { name: '1366x768', width: 1366, height: 768, phone: false },
  { name: '600x400 small desktop window', width: 600, height: 400, phone: false },
  { name: '390x844 phone', width: 390, height: 844, phone: true },
  { name: '844x390 phone, landscape', width: 844, height: 390, phone: true },
];
for (const { name, width, height, phone } of windows)
  test.describe(name, () => {
    test.use({
      viewport: { width, height },
      isMobile: phone,
      hasTouch: phone,
      deviceScaleFactor: phone ? 3 : 1,
    });
    test('the loading screen shows the reef in every corner', async ({ page }) => {
      const errors = watchForPageErrors(page);
      await holdStart(page);
      await page.goto('/');
      await expectHeld(page);
      await expectStartCornersAreReef(page, width, height);
      expect(errors).toEqual([]);
    });
  });

const phones = [
  { width: 390, height: 844, insets: { top: 47, right: 0, bottom: 34, left: 0 } },
  { width: 360, height: 640, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
];
for (const { width, height, insets } of phones)
  test.describe(`upright phone, ${width}x${height}`, () => {
    test.use({
      viewport: { width, height },
      screen: { width, height },
      isMobile: true,
      hasTouch: true,
    });
    /**
     * Inside the safe area, as wide as decision 278 says (62 % of the width, at most 40 % of the
     * height) and clear of the bar, so nothing is cut off or covered.
     */
    test('the icon of the loading screen is whole', async ({ page }) => {
      const session = await page.context().newCDPSession(page);
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
      await holdStart(page);
      await page.goto('/');
      await expectHeld(page);
      const icon = await boxOf(page, '.loading-icon');
      const safe = {
        x: insets.left,
        y: insets.top,
        width: width - insets.left - insets.right,
        height: height - insets.top - insets.bottom,
      };
      expect(insideOf(icon, safe, 1), `icon ${JSON.stringify(icon)}`).toBe(true);
      expect(icon.width).toBeCloseTo(Math.min(0.62 * width, 0.4 * height), 0);
      expect(icon.width).toBeCloseTo(icon.height, 0);
      const bar = await boxOf(page, '.loading-screen progress');
      expect(icon.y + icon.height, 'icon above the bar').toBeLessThanOrEqual(bar.y);
      // The links under the bar: whole, a thumb's size, and a press reaches them.
      for (const name of ['Terms', 'Privacy']) {
        const link = page.locator('.asset-gate').getByRole('link', { name });
        const box = (await link.boundingBox())!;
        expect(insideOf(box, safe, 1), `${name} ${JSON.stringify(box)}`).toBe(true);
        expect(box.height).toBeGreaterThanOrEqual(43.9);
        expect(box.y, `${name} under the bar`).toBeGreaterThanOrEqual(bar.y + bar.height);
        await link.click({ trial: true });
      }
    });
  });
