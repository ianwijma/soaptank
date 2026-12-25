import { execFileSync } from 'node:child_process';
import { passStartScreen } from './start-screen';
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { defaultDrawSize } from '../../src/game/core/draw-size';
import type { HudLayout, Rect } from '../../src/game/core/hud-layout';
import { stageScale } from '../../src/game/core/view-geometry';
import { waitForMainMenu } from './main-menu';
import { fixNextRunSeed } from './journey/pilot';

/** The window shapes the wide view is checked at (docs/v2-plan.md, workstream A). */
export interface Device {
  name: string;
  width: number;
  height: number;
  phone: boolean;
}
export const DEVICES: Device[] = [
  { name: '1920x1080', width: 1920, height: 1080, phone: false },
  { name: '1366x768', width: 1366, height: 768, phone: false },
  { name: '2560x1080 ultrawide', width: 2560, height: 1080, phone: false },
  { name: '600x400 small desktop window', width: 600, height: 400, phone: false },
  { name: '1921x1081 odd size', width: 1921, height: 1081, phone: false },
  { name: '390x844 phone', width: 390, height: 844, phone: true },
  { name: '844x390 phone, landscape', width: 844, height: 390, phone: true },
];

/** The draw size the stylesheet picks for a device (its media query). */
export const drawSizeOf = ({ width, height, phone }: Device) =>
  defaultDrawSize({ coarsePointer: phone, shortSide: Math.min(width, height) });

/**
 * Opens the game and starts a new run from the main menu. The browser may be busy with other work
 * (a shared machine), and a run's canvas takes a moment: this waits for it for a minute.
 *
 * The HUD on the canvas (`paintedHud`, `waitForHud`) is only there with `useRealRenderer`.
 */
export async function beginRun(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await fixNextRunSeed(page, 185);
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 60000 });
  await expect(page.getByLabel('Tank health')).toBeAttached({ timeout: 30000 });
}

const layouts = new Map<string, HudLayout>();
/**
 * The HUD layout of a window's own view, as the game must choose it (no weapon panel height). It
 * is worked out by `layout-cli.ts` under Bun, with the layout's real code and data.
 */
export function layoutOf(
  device: Pick<Device, 'width' | 'height' | 'phone'>,
  drawSize = drawSizeOf(device as Device),
  panelHeight = 0,
): HudLayout {
  const { width, height } = device,
    kind = device.phone ? 'phone' : 'desktop',
    key = [width, height, drawSize, kind, panelHeight].join('x');
  let layout = layouts.get(key);
  if (!layout) {
    layout = JSON.parse(
      execFileSync(
        'bun',
        [
          resolve('e2e/helpers/layout-cli.ts'),
          String(width),
          String(height),
          String(drawSize),
          kind,
          String(panelHeight),
        ],
        { encoding: 'utf8' },
      ),
    ) as HudLayout;
    layouts.set(key, layout);
  }
  return layout;
}

/** CSS pixels per stage pixel of the stage while a game is the screen, and while a panel is up. */
export const gameScaleOf = (device: Device, drawSize = drawSizeOf(device)) =>
  stageScale({ width: device.width, height: device.height, drawSize, game: true });
/** The scale at which a 550x450 panel shows over a run: min(draw size, fit). */
export const panelScaleOf = (device: Device, drawSize = drawSizeOf(device)) =>
  stageScale({ width: device.width, height: device.height, drawSize, game: false });

/**
 * Runs `fn(world, arg)` in the page on the World of the run on screen. The World is read from the
 * props the game screen was given (no debug global), as `wide-view.spec.ts` does. Between two runs
 * (Restart, a page that is still opening one) it waits a little for the next one.
 */
export function withWorld<A, R>(
  page: Page,
  fn: (world: Record<string, any>, arg: A) => R, // eslint-disable-line @typescript-eslint/no-explicit-any
  arg?: A,
): Promise<Awaited<R>> {
  return page.evaluate(
    async ({ source, arg }) => {
      type Fiber = { memoizedProps?: { world?: unknown }; return?: Fiber };
      const find = () => {
        const host = document.querySelector('.game-canvas');
        const key = host && Object.keys(host).find((name) => name.startsWith('__reactFiber$'));
        let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
        for (; fiber; fiber = fiber.return) {
          const world = fiber.memoizedProps?.world as Record<string, unknown> | undefined;
          if (world && 'mode' in world) return world;
        }
        return undefined;
      };
      let world = find();
      for (let tries = 0; !world && tries < 100; tries++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        world = find();
      }
      if (!world) throw new Error('no run on screen');
      return new Function('world', 'arg', `return (${source})(world, arg)`)(world, arg);
    },
    { source: fn.toString(), arg },
  );
}

const parse = (text: string | undefined): Rect | null => {
  if (!text) return null;
  const [x, y, width, height] = text.split(',').map(Number);
  return { x, y, width, height };
};

/** Where the HUD groups are painted, in view (canvas) pixels, as the renderer publishes them. */
export async function paintedHud(page: Page) {
  const data = await page
    .locator('.game-canvas canvas')
    .evaluate((canvas) => ({ ...(canvas as HTMLCanvasElement).dataset }));
  return {
    minimap: parse(data.hudMinimap),
    bars: parse(data.hudBars),
    weapons: parse(data.hudWeapons),
  };
}

/**
 * Keeps the HUD panels out at their resting places (they slide away after 75 idle frames) and has
 * the weapon panel revealed, then waits until they have stopped moving.
 */
export async function waitForHud(page: Page) {
  await withWorld(page, (world) => {
    const keep = () => {
      world.hud.lifeIdle = 0;
      world.hud.fireIdle = 0;
    };
    keep();
    window.setInterval(keep, 5);
  });
  // The renderer publishes the places every 30 frames: the same three times in a row, a second
  // apart, is a HUD that has stopped moving.
  let last = '',
    same = 0;
  await expect
    .poll(
      async () => {
        const { minimap, bars, weapons } = await paintedHud(page);
        const now = JSON.stringify([minimap, bars, weapons]);
        same = !!minimap && !!bars && !!weapons && now === last ? same + 1 : 0;
        last = now;
        return same >= 3;
      },
      { timeout: 40000, intervals: [1000] },
    )
    .toBe(true);
  return paintedHud(page);
}

export const centre = (r: Rect): [number, number] => [r.x + r.width / 2, r.y + r.height / 2];
export const grown = (r: Rect, by: number): Rect => ({
  x: r.x - by,
  y: r.y - by,
  width: r.width + 2 * by,
  height: r.height + 2 * by,
});
/** The edges of two rectangles are within `tolerance` of each other (an edge each). */
export function expectNear(actual: Rect | null, expected: Rect, label: string, tolerance = 1.5) {
  expect(actual, label).not.toBeNull();
  const edges = (r: Rect) => [r.x, r.y, r.x + r.width, r.y + r.height];
  const wanted = edges(expected);
  edges(actual!).forEach((edge, i) =>
    expect(Math.abs(edge - wanted[i]!), `${label}, edge ${i}`).toBeLessThanOrEqual(tolerance),
  );
}
export const insideOf = (r: Rect, outer: Rect, slack = 0.5) =>
  r.x >= outer.x - slack &&
  r.y >= outer.y - slack &&
  r.x + r.width <= outer.x + outer.width + slack &&
  r.y + r.height <= outer.y + outer.height + slack;

/** An element's rectangle in CSS pixels of the window. */
export async function boxOf(page: Page, selector: string): Promise<Rect> {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, selector).not.toBeNull();
  return box!;
}
