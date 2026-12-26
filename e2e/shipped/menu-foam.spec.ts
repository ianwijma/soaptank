import { expect, test, type Page } from '@playwright/test';
import { watchForPageErrors } from '../helpers/journey/app';
import { waitForMainMenu } from '../helpers/main-menu';
import { distance, readAreas } from '../helpers/read-areas';
import { passStartScreen } from '../helpers/start-screen';
import { homeLayout, homeSeats } from '../../src/game/render/menu-foam';

// Home as one lump of foam (decision 293), drawn with the live reef behind it. The test build draws
// no foam (its buttons have a plain bubble), so what is drawn is checked on the shipped build.
test.describe.configure({ mode: 'parallel' });
const WIDTH = 800,
  HEIGHT = 600;
test.use({ viewport: { width: WIDTH, height: HEIGHT }, reducedMotion: 'reduce' });

/** The page is told that it has a graphics chip: without one there is no live reef and no foam. */
async function openHome(page: Page, chip: boolean) {
  if (chip)
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype,
        read = gl.getParameter;
      gl.getParameter = function (this: WebGL2RenderingContext, name: number) {
        return name === 0x9246 ? 'A graphics chip' : read.call(this, name);
      };
    });
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
}
const menu = (page: Page) => page.locator('.foam-menu');

/** A small bubble that no button touches: its middle and its bright rim (the middle is clear). */
const suds = (() => {
  const layout = homeLayout(WIDTH, HEIGHT),
    seat = homeSeats(false).find(({ id }) => id === 'suds-6')!;
  return {
    x: Math.round(layout.x + seat.x * layout.scale),
    y: Math.round(layout.y + seat.y * layout.scale),
    r: Math.round(seat.r * layout.scale),
  };
})();
async function rimColour(page: Page, bubble = suds) {
  // The left of the rim, bright on dark coral. Only these pixels: a picture of the whole window takes
  // longer than the bubble stays away.
  const clip = { x: bubble.x - bubble.r - 1, y: bubble.y - 3, width: 4, height: 6 },
    [data] = await readAreas(page, await page.screenshot({ type: 'png', scale: 'css', clip }), [
      [0, 0, clip.width, clip.height],
    ]);
  return [0, 1, 2].map((c) => {
    let sum = 0;
    for (let i = c; i < data!.length; i += 4) sum += data![i]!;
    return sum / (data!.length / 4);
  });
}

test('the foam is drawn with a small bubble to pop, which comes back', async ({ page }) => {
  test.setTimeout(150000);
  const errors = watchForPageErrors(page);
  // It stays away as long as it ever does (4.5 s): a slow machine needs the time to look.
  await page.addInitScript(() => (Math.random = () => 0.999));
  await openHome(page, true);
  await expect(menu(page)).toHaveAttribute('data-painted', 'true', { timeout: 60000 });
  await expect(page.locator('.main-menu-controls')).toHaveCSS('opacity', '1');
  await page.waitForTimeout(500);
  // (With reduced motion nothing else moves: the light stands still and the lump does not sway.)
  const whole = await rimColour(page);
  await page.mouse.move(suds.x, suds.y);
  await expect(menu(page)).toHaveCSS('cursor', 'pointer');
  await page.mouse.click(suds.x, suds.y);
  await expect
    .poll(async () => distance(await rimColour(page), whole), { timeout: 4400 })
    .toBeGreaterThan(25);
  await expect
    .poll(async () => distance(await rimColour(page), whole), { timeout: 30000 })
    .toBeLessThan(6);
  // The loose bubbles: with this `Math.random` all of them lie in the corner at the bottom right.
  const loose = { x: WIDTH - 1, y: HEIGHT - 1, r: 47 },
    there = await rimColour(page, loose);
  await page.mouse.move(loose.x - 10, loose.y - 10);
  await expect(menu(page)).toHaveCSS('cursor', 'pointer');
  for (let i = 0; i < 13; i++) await page.mouse.click(loose.x - 10, loose.y - 10);
  await expect
    .poll(async () => distance(await rimColour(page, loose), there), { timeout: 4400 })
    .toBeGreaterThan(15);
  // No button was pressed.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  expect(errors).toEqual([]);
});

test('without a graphics chip every button has a plain bubble, and works', async ({ page }) => {
  await openHome(page, false);
  await expect(menu(page)).toHaveAttribute('data-painted', 'false');
  const plain = () =>
    page
      .locator('.foam-play .foam-face')
      .evaluate((face) => getComputedStyle(face, '::before').opacity);
  expect(await plain()).toBe('1');
  // Nothing moves over or under the reef's picture: such a device takes up to a second for a frame.
  await expect(page.locator('.main-background')).toHaveCount(0);
  const face = page.locator('.foam-play .foam-face');
  await expect(face).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)', { timeout: 30000 });
  await page.waitForTimeout(1000);
  await expect(face).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)', { timeout: 100 });
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
});
