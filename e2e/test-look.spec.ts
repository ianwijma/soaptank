import { expect, test } from '@playwright/test';
import { TEST_LOOK_MARKER } from '../tools/test-look';
import { TEST_BUBBLE_COLOR, TEST_GROUND_COLOR } from '../tools/test-look/marker';
import { watchForPageErrors } from './helpers/journey/app';
import { enterRunFromLanding, useRealRenderer } from './helpers/photoreal';

// The control of `shipped/test-look-absent.spec.ts`: this group does run on the test build, so the
// marker that must be missing from a shipped build is a real one.
test('the browser tests run on the test build: home shows with no photoreal file loaded', async ({
  page,
}) => {
  const files: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/photoreal/')) files.push(pathname);
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { __soaptankTestLook?: string }).__soaptankTestLook,
    ),
  ).toBe(TEST_LOOK_MARKER);
  expect(files).toEqual([]);
});

test('the light renderer draws the run as blue circles, with no WebGL and no file', async ({
  page,
}) => {
  const files: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/photoreal/')) files.push(pathname);
  });
  const errors = watchForPageErrors(page);
  // The default look, so the photoreal picture is wanted.
  await enterRunFromLanding(page, '/');
  const canvas = page.locator('.game-canvas canvas');
  await expect(canvas).toHaveAttribute('data-test-look', TEST_LOOK_MARKER);
  // A canvas has one kind of context: this one holds the 2D one.
  expect(await canvas.evaluate((c: HTMLCanvasElement) => c.getContext('webgl2') === null)).toBe(
    true,
  );
  const pixels = () =>
    canvas.evaluate(
      (c: HTMLCanvasElement, [blue, ground]) => {
        const context = c.getContext('2d')!,
          hex = (x: number, y: number, w: number, h: number) => {
            const { data } = context.getImageData(x, y, w, h),
              found = new Set<string>();
            for (let i = 0; i < data.length; i += 4)
              found.add(
                '#' +
                  [data[i]!, data[i + 1]!, data[i + 2]!]
                    .map((v) => v.toString(16).padStart(2, '0'))
                    .join(''),
              );
            return found;
          },
          // The player's tank is at the middle of the view.
          side = Math.floor(Math.min(c.width, c.height) / 4);
        return {
          ground: hex(0, 0, 1, 1).has(ground!),
          blue: hex((c.width - side) >> 1, (c.height - side) >> 1, side, side).has(blue!),
        };
      },
      [TEST_BUBBLE_COLOR, TEST_GROUND_COLOR],
    );
  await expect.poll(pixels).toEqual({ ground: true, blue: true });
  expect(files).toEqual([]);
  expect(errors).toEqual([]);
});

test('a run has the real, photoreal renderer when a spec asks for it', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 400 });
  await useRealRenderer(page);
  await enterRunFromLanding(page, '/');
  await expect(page.locator('.game-canvas canvas')).not.toHaveAttribute('data-test-look');
  await expect.poll(() => page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
});
