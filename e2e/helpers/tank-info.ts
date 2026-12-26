import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import { VISIBLE_AREA } from '../../src/game/core/constants';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface InfoPiece {
  name: string;
  x: number;
  y: number;
  bounds: Box;
}

// The authored places of the pieces, from the data the game reads (the browser tests read data
// files with `readFileSync`; a JSON import needs an attribute the test loader does not add).
const TANK_INFO_PIECES: InfoPiece[] = JSON.parse(
  readFileSync('src/game/data/hud-geometry.json', 'utf8'),
).tankInfo.pieces;
const PORTRAIT = TANK_INFO_PIECES.find((piece) => piece.name === 'TankImage_mc')!;
/** What of the tank information is drawn: text, headings and the back button. */
const DRAWN =
  '.tank-info-field, .tank-info-title, .tank-info-category, .tank-info-attributes, .tank-info-back';

const within = (inner: Box, outer: Box, slack: number) =>
  inner.x >= outer.x - slack &&
  inner.y >= outer.y - slack &&
  inner.x + inner.width <= outer.x + outer.width + slack &&
  inner.y + inner.height <= outer.y + outer.height + slack;

/**
 * The tank information inside the pause panel, once its pieces have come to rest, as the browser
 * lays it out: the panel is a 550x450 layout scaled about the view's centre, and every piece is
 * where the authored layout puts it relative to the panel, which is wholly inside the window. On a
 * phone held upright the panel's layer is scaled up to the draw size, past the panel and the
 * window's sides, and some pieces move sideways into the middle: they are then placed by the
 * layer's box. The portrait is checked by its real rectangle (the drawn circle of the tank, not only a transform
 * value): at its place relative to the panel's centre, inside the panel and inside the window. So
 * is every drawn text and button.
 *
 * `dialog` is the pause dialog showing the tank information; `window` is the viewport.
 */
export async function expectTankInfoSettled(
  page: Page,
  dialog: Locator,
  label: string,
  window: { width: number; height: number },
) {
  // The pieces come in one after the other: wait until the last of them is at its authored place.
  await expect
    .poll(
      () =>
        dialog.evaluate(
          (root, pieces) =>
            Math.max(
              ...pieces.map(({ name, x, y }) => {
                const node = root.querySelector<HTMLElement>(`[data-info-piece="${name}"]`)!,
                  matrix = new DOMMatrix(getComputedStyle(node).transform);
                return Math.hypot(matrix.e - x, matrix.f - y);
              }),
            ),
          TANK_INFO_PIECES.map(({ name, x, y }) => ({ name, x, y })),
        ),
      { timeout: 30000, message: `${label}: the pieces settle` },
    )
    // The easing stops where a step is under the display rounding: up to half a pixel short.
    .toBeLessThan(0.6);
  await expect(dialog.locator('.tank-portrait canvas'), `${label}: portrait canvas`).toBeVisible();
  const panel = (await dialog.locator('.pause-info').boundingBox())!,
    screen: Box = { x: 0, y: 0, ...window };
  expect(within(panel, screen, 0.5), `${label}: panel inside the window`).toBe(true);
  expect(
    Math.abs(panel.height - VISIBLE_AREA.height * (panel.width / VISIBLE_AREA.width)),
    `${label}: panel shape`,
  ).toBeLessThan(1.5);
  // The box the pieces are laid out in: the panel's, or the larger one of an upright phone.
  const content = (await dialog.locator('.pause-button-layer').boundingBox())!,
    scale = content.width / VISIBLE_AREA.width,
    upright = content.width > panel.width + 1,
    // How far the portrait moves sideways on an upright phone (globals.css), in layout pixels.
    shift = upright ? -5 : 0;
  expect(upright, `${label}: only an upright window has a larger layer`).toBe(
    window.width < 600 && window.height > window.width,
  );
  // The portrait's element is centred on the piece's place; its circle is the piece's bounds.
  const portrait = (await dialog.locator('.tank-portrait').boundingBox())!,
    expected = {
      x: content.x + (PORTRAIT.x + shift) * scale,
      y: content.y + PORTRAIT.y * scale,
    };
  expect(
    Math.abs(portrait.x + portrait.width / 2 - expected.x),
    `${label}: portrait across`,
  ).toBeLessThan(1.5);
  expect(
    Math.abs(portrait.y + portrait.height / 2 - expected.y),
    `${label}: portrait down`,
  ).toBeLessThan(1.5);
  const circle: Box = {
    x: expected.x + PORTRAIT.bounds.x * scale,
    y: expected.y + PORTRAIT.bounds.y * scale,
    width: PORTRAIT.bounds.width * scale,
    height: PORTRAIT.bounds.height * scale,
  };
  expect(within(circle, content, 1), `${label}: portrait inside the panel`).toBe(true);
  expect(within(circle, screen, 1), `${label}: portrait inside the window`).toBe(true);
  // Everything drawn is inside the panel, so nothing is cut off by it.
  const drawn: Box[] = await dialog.locator(DRAWN).evaluateAll((nodes) =>
    nodes.map((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
  expect(drawn.length, `${label}: pieces drawn`).toBeGreaterThan(6);
  for (const [index, box] of drawn.entries()) {
    expect(within(box, content, 1), `${label}: piece ${index} inside the panel`).toBe(true);
    expect(within(box, screen, 1), `${label}: piece ${index} inside the window`).toBe(true);
  }
}
