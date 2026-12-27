import { expect, test, type Page } from '@playwright/test';
import { useRealRenderer } from './helpers/photoreal';
import type { HudShow } from '../tools/fixtures/hud-layout';
import type { HudLayout, Rect } from '../src/game/core/hud-layout';

test.use({ viewport: { width: 1400, height: 1000 } });
// Every `show` builds a new photoreal renderer, about 4 s on a CI runner with software GL, and one
// test needs 17 of them.
test.describe.configure({ timeout: 180000 });

interface Report {
  layout: HudLayout;
  drawn: Record<'minimap' | 'bars' | 'weapons' | 'editSlider', Rect | null>;
  text: Record<'name' | 'count', Rect>;
  hash: number;
}
type Fixture = {
  show: (shown: HudShow) => Promise<Report>;
  state: () => {
    pause: number;
    map: number;
    edit: number;
    helpClosed: number;
    mapHovered: boolean;
  };
};
type FixtureWindow = Window & { hudLayoutFixture: Fixture };

const desktop = (width: number, height: number): HudShow => ({ width, height, kind: 'desktop' });
const phone = (width: number, height: number): HudShow => ({ width, height, kind: 'phone' });
const TODAY = desktop(550, 450);
const VIEWS = [
  TODAY,
  desktop(960, 540),
  desktop(1280, 720),
  desktop(480, 600),
  phone(390, 844),
  phone(844, 390),
  phone(1000, 560),
];
/** How far the shade of a glass reaches past it, as this fixture sees it, in HUD units. */
const SHADE = 6;

/** `unpainted`: for the tests that read places and sizes only, never `drawn` or `hash`. */
async function open(page: Page, options: { unpainted?: boolean } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  if (options.unpainted) await useRealRenderer(page, options);
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('hud-layout');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForFunction(() => 'hudLayoutFixture' in window, undefined, { timeout: 60000 });
  return errors;
}
const show = (page: Page, shown: HudShow) =>
  page.evaluate(
    (options) => (window as unknown as FixtureWindow).hudLayoutFixture.show(options),
    shown,
  );
const state = (page: Page) =>
  page.evaluate(() => (window as unknown as FixtureWindow).hudLayoutFixture.state());
/** An element's rectangle in the fixture's view, which sits at the page's top left. */
const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;

function near(actual: Rect | null, expected: Rect, label: string, tolerance = 1) {
  expect(actual, label).not.toBeNull();
  const edges = (r: Rect) => [r.x, r.y, r.x + r.width, r.y + r.height];
  const wanted = edges(expected);
  edges(actual!).forEach((edge, i) =>
    expect(Math.abs(edge - wanted[i]!), `${label}, edge ${i}`).toBeLessThanOrEqual(tolerance),
  );
}
const inside = (r: Rect, outer: Rect) =>
  r.x >= outer.x &&
  r.y >= outer.y &&
  r.x + r.width <= outer.x + outer.width &&
  r.y + r.height <= outer.y + outer.height;
const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const centre = (r: Rect) => [r.x + r.width / 2, r.y + r.height / 2] as const;

test('every HUD piece and its hit area is where the layout puts it', async ({ page }) => {
  const errors = await open(page);
  const textHeights = new Set<string>();
  for (const view of VIEWS) {
    const name = `${view.kind} ${view.width}x${view.height}`;
    const { layout, drawn, text } = await show(page, view);
    const { rects } = layout,
      barsWidth = rects.bars.width,
      unit = view.kind === 'phone' ? 1 : 0.5;
    // A glass paints a soft shade round its rectangle: that much more at each side.
    const shaded = (rect: Rect) => ({
      x: rect.x - SHADE * unit,
      y: rect.y - SHADE * unit,
      width: rect.width + 2 * SHADE * unit,
      height: rect.height + 2 * SHADE * unit,
    });
    near(drawn.minimap, shaded(rects.minimap), `${name} minimap`, 2);
    near(drawn.bars, shaded(rects.bars), `${name} bars`, 2);
    near(drawn.weapons, shaded(rects.weapons), `${name} weapons`, 2);
    // Under the map, as wide as it is.
    const slider = {
      x: rects.minimap.x,
      y: rects.minimap.y + rects.minimap.height + 8 * unit,
      width: rects.minimap.width,
      height: 36 * unit,
    };
    near(drawn.editSlider, shaded(slider), `${name} edit slider`, 2);
    near(await box(page, '.pause-hit'), rects.pause, `${name} pause`);
    near(await box(page, '.edit-hit'), slider, `${name} edit hit area`);
    const map = await box(page, '.map-hit');
    expect([map.x, map.y], `${name} map hit area`).toEqual([rects.minimap.x, rects.minimap.y]);

    expect(inside(text.name, rects.bars), `${name} tank name inside the panel`).toBe(true);
    expect(inside(text.count, rects.bars), `${name} bubble count inside the panel`).toBe(true);
    expect(overlap(text.name, text.count), `${name} name and count apart`).toBe(false);
    textHeights.add(`${view.kind} ${text.name.height.toFixed(2)}/${text.count.height.toFixed(2)}`);

    const groups = Object.entries(rects);
    groups.forEach(([first, a], i) =>
      groups.slice(i + 1).forEach(([second, b]) => {
        expect(overlap(a, b), `${name} ${first}/${second}`).toBe(false);
      }),
    );
    expect(overlap(rects.bars, slider), `${name} bars/edit button`).toBe(false);
    // The bars: at the top and centred on a wide enough phone, otherwise bottom left.
    if (layout.slide === 'top') {
      expect(Math.abs(rects.bars.x + barsWidth / 2 - view.width / 2)).toBeLessThan(0.01);
      expect(Math.abs(rects.bars.y - rects.minimap.y)).toBeLessThan(0.01);
    } else expect(view.height - rects.bars.y - rects.bars.height).toBeLessThanOrEqual(12.01);
  }
  // Shorter bars, same text: one pair of text heights in every view of a kind.
  expect([...textHeights]).toHaveLength(2);
  expect((await show(page, phone(390, 844))).layout.slide).toBe('bottom');
  expect((await show(page, phone(844, 390))).layout.slide).toBe('top');
  expect(errors).toEqual([]);
});

test('a long name of wide letters ends before the bubble count', async ({ page }) => {
  const errors = await open(page, { unpainted: true });
  const name = 'W'.repeat(25);
  // A usual phone, the narrowest one, and a desktop's full and least widths.
  for (const view of [phone(390, 844), phone(320, 568), desktop(960, 540), desktop(160, 400)]) {
    const { layout, text } = await show(page, { ...view, name });
    const label = `${view.width} wide, bars ${layout.rects.bars.width}`;
    const gap = text.count.x - (text.name.x + text.name.width);
    expect(gap, label).toBeGreaterThan(view.kind === 'phone' ? 4 : 2);
    expect(inside(text.name, layout.rects.bars), label).toBe(true);
  }
  expect((await show(page, desktop(160, 400))).layout.rects.bars.width).toBe(150);
  expect(errors).toEqual([]);
});

test('the panels slide fully out of every view and the weapons wait for a reveal', async ({
  page,
}) => {
  const errors = await open(page);
  for (const view of VIEWS) {
    const name = `${view.kind} ${view.width}x${view.height}`;
    const hidden = await show(page, { ...view, barsProgress: 1, weaponsProgress: 1 });
    expect(hidden.drawn.bars, `${name} bars hidden`).toBeNull();
    expect(hidden.drawn.weapons, `${name} weapons hidden`).toBeNull();
    const unrevealed = await show(page, { ...view, revealed: false });
    expect(unrevealed.drawn.weapons, `${name} before the first reveal`).toBeNull();
    expect(unrevealed.drawn.bars, name).not.toBeNull();
  }
  // Part way: down from the bottom on a desktop and a narrow phone, up from the top on a wide one.
  for (const [view, down] of [
    [desktop(960, 540), true],
    [phone(390, 844), true],
    [phone(844, 390), false],
  ] as const) {
    const part = await show(page, { ...view, barsProgress: 0.3 });
    const moved = part.drawn.bars!.y - part.layout.rects.bars.y;
    // (The whole way is a panel and its margin; the shade starts a little above the panel.)
    if (down) expect(moved).toBeGreaterThan(4);
    else {
      // Cut off by the top edge: only the panel's bottom tells how far it went.
      const bottom = part.drawn.bars!.y + part.drawn.bars!.height;
      expect(bottom).toBeLessThan(part.layout.rects.bars.y + part.layout.rects.bars.height - 4);
    }
  }
  expect(errors).toEqual([]);
});

test('the 550x450 desktop layout draws the picture of the default one', async ({ page }) => {
  const errors = await open(page);
  const places = async () => [
    await box(page, '.pause-hit'),
    await box(page, '.map-hit'),
    await box(page, '.edit-hit'),
  ];
  for (const progress of [0, 0.3, 1]) {
    const shown = { ...TODAY, barsProgress: progress, weaponsProgress: progress };
    const given = await show(page, shown);
    const givenPlaces = await places();
    const standard = await show(page, { ...shown, defaultLayout: true });
    expect(standard.hash, `progress ${progress}`).toBe(given.hash);
    expect(await places()).toEqual(givenPlaces);
  }
  // The overlays' places of the 550x450 game.
  expect((await places())[0]).toEqual({ x: 516, y: 416, width: 26, height: 26 });
  expect((await places())[1]).toEqual({ x: 8, y: 8, width: 22, height: 22 });
  expect(errors).toEqual([]);
});

test('clicks land on the drawn pause button, minimap and edit slider', async ({ page }) => {
  const errors = await open(page);
  for (const view of [desktop(1280, 720), phone(390, 844)]) {
    const { layout, drawn } = await show(page, view);
    await page.mouse.click(...centre(layout.rects.pause));
    expect((await state(page)).pause).toBe(1);
    const button = { ...layout.rects.minimap, width: 22, height: 22 };
    await page.mouse.move(...centre(button));
    expect((await state(page)).mapHovered).toBe(true);
    await page.mouse.click(...centre(button));
    expect((await state(page)).map).toBe(1);
    await page.mouse.click(...centre(drawn.editSlider!));
    expect((await state(page)).edit).toBe(1);
  }
  expect(errors).toEqual([]);
});

test('the secondary weapon help is centred on the view', async ({ page }) => {
  const errors = await open(page, { unpainted: true });
  const help = async (view: HudShow) => {
    await show(page, { ...view, screen: 'help' });
    return [await box(page, '.secondary-help-copy'), await box(page, '.secondary-help-close')];
  };
  const today = await help(TODAY);
  const wide = desktop(960, 540);
  const [dx, dy] = [(960 - 550) / 2, (540 - 450) / 2];
  (await help(wide)).forEach((piece, i) => {
    expect(piece.x - today[i]!.x).toBeCloseTo(dx, 1);
    expect(piece.y - today[i]!.y).toBeCloseTo(dy, 1);
  });
  expect(errors).toEqual([]);
});
