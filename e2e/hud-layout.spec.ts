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
    infoClosed: number;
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
/** The edit slider at rest in the compact map's mode: x 24 and bounds from hud-geometry.json. */
const SLIDER = { x: 12, y: 112, width: 122, height: 24 };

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

function near(actual: Rect | null, expected: Rect, label: string) {
  expect(actual, label).not.toBeNull();
  const edges = (r: Rect) => [r.x, r.y, r.x + r.width, r.y + r.height];
  const wanted = edges(expected);
  edges(actual!).forEach((edge, i) =>
    expect(Math.abs(edge - wanted[i]!), `${label}, edge ${i}`).toBeLessThanOrEqual(1),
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
    const { rects, offsets, barsWidth } = layout;
    // The map's glass paints exactly its rectangle: it has no outline around it.
    near(drawn.minimap, rects.minimap, `${name} minimap`);
    near(drawn.bars, rects.bars, `${name} bars`);
    near(drawn.weapons, rects.weapons, `${name} weapons`);
    const slider = {
      ...SLIDER,
      x: SLIDER.x + offsets.editSlider.x,
      y: SLIDER.y + offsets.editSlider.y,
    };
    near(drawn.editSlider, slider, `${name} edit slider`);
    near(await box(page, '.pause-hit'), rects.pause, `${name} pause`);
    near(await box(page, '.edit-hit'), slider, `${name} edit hit area`);
    const map = await box(page, '.map-hit');
    expect([map.x, map.y], `${name} map hit area`).toEqual([rects.minimap.x, rects.minimap.y]);

    expect(Math.abs(drawn.bars!.width - barsWidth), `${name} bars width`).toBeLessThanOrEqual(1);
    expect(inside(text.name, rects.bars), `${name} tank name inside the panel`).toBe(true);
    expect(inside(text.count, rects.bars), `${name} bubble count inside the panel`).toBe(true);
    expect(overlap(text.name, text.count), `${name} name and count apart`).toBe(false);
    textHeights.add(`${text.name.height.toFixed(2)}/${text.count.height.toFixed(2)}`);

    const groups = Object.entries(rects);
    groups.forEach(([first, a], i) =>
      groups.slice(i + 1).forEach(([second, b]) => {
        // With the bars at the bottom of a view no wider than today's, the pause button sits
        // inside the panel's right end, by design; a wider view parts them, and an upright phone
        // has the button above the bars.
        const together =
          layout.slide === 'bottom' &&
          view.width <= 550 &&
          !layout.upright &&
          first === 'bars' &&
          second === 'pause';
        expect(overlap(a, b), `${name} ${first}/${second}`).toBe(together);
      }),
    );
    expect(overlap(rects.bars, slider), `${name} bars/edit button`).toBe(false);
    // The bars: at the top and centred on a wide enough phone, otherwise bottom left.
    if (layout.slide === 'top') {
      expect(Math.abs(rects.bars.x + barsWidth / 2 - view.width / 2)).toBeLessThan(0.01);
      expect(Math.abs(rects.bars.y - rects.minimap.y)).toBeLessThan(0.01);
    } else expect(view.height - rects.bars.y - rects.bars.height).toBeLessThanOrEqual(11.01);
  }
  // Shorter bars, same text: one pair of text heights in every view.
  expect([...textHeights]).toHaveLength(1);
  expect((await show(page, desktop(480, 600))).layout.barsWidth).toBeLessThan(524);
  expect((await show(page, phone(390, 844))).layout.slide).toBe('bottom');
  expect((await show(page, phone(844, 390))).layout.slide).toBe('top');
  expect(errors).toEqual([]);
});

test('a long name of wide letters ends before the bubble count', async ({ page }) => {
  const errors = await open(page, { unpainted: true });
  const name = 'W'.repeat(25);
  // A 390 wide phone, and views that give the panel its 390 and 300 widths.
  for (const view of [phone(390, 844), desktop(416, 600), desktop(320, 600)]) {
    const { layout, text } = await show(page, { ...view, name });
    const label = `${view.width} wide, bars ${layout.barsWidth}`;
    const gap = text.count.x - (text.name.x + text.name.width);
    expect(gap, label).toBeGreaterThan(4);
    expect(inside(text.name, layout.rects.bars), label).toBe(true);
  }
  expect((await show(page, desktop(320, 600))).layout.barsWidth).toBe(300);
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
    const part = await show(page, { ...view, barsProgress: 0.2 });
    const moved = part.drawn.bars!.y - part.layout.rects.bars.y;
    if (down) expect(moved).toBeGreaterThan(15);
    else {
      // Cut off by the top edge: only the panel's bottom tells how far it went.
      const bottom = part.drawn.bars!.y + part.drawn.bars!.height;
      expect(bottom).toBeLessThan(part.layout.rects.bars.y + part.layout.rects.bars.height - 15);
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
  expect((await places())[0]).toEqual({ x: 512, y: 410, width: 24, height: 24 });
  expect((await places())[1]).toMatchObject({ x: 12, y: 12.5 });
  expect(errors).toEqual([]);
});

test('clicks land on the drawn pause button, minimap and edit slider', async ({ page }) => {
  const errors = await open(page);
  for (const view of [desktop(1280, 720), phone(390, 844)]) {
    const { layout, drawn } = await show(page, view);
    await page.mouse.click(...centre(layout.rects.pause));
    expect((await state(page)).pause).toBe(1);
    const button = { ...layout.rects.minimap, width: 24, height: 24 };
    await page.mouse.move(...centre(button));
    expect((await state(page)).mapHovered).toBe(true);
    await page.mouse.click(...centre(button));
    expect((await state(page)).map).toBe(1);
    await page.mouse.click(...centre(drawn.editSlider!));
    expect((await state(page)).edit).toBe(1);
  }
  expect(errors).toEqual([]);
});

test('the secondary weapon help and tank information are centred on the view', async ({ page }) => {
  const errors = await open(page, { unpainted: true });
  const help = async (view: HudShow) => {
    await show(page, { ...view, screen: 'help' });
    return [await box(page, '.secondary-help-copy'), await box(page, '.secondary-help-close')];
  };
  const title = '[data-info-piece="Title_mc"]';
  const info = async (view: HudShow) => {
    await show(page, { ...view, screen: 'info' });
    // The title eases down to its place (40.5); wait until it has stopped there.
    await expect
      .poll(async () => Math.abs((await box(page, title)).y - view.height / 2 + 225 - 40.5), {
        timeout: 20000,
      })
      // The easing rounds to twips and stops just short of its target.
      .toBeLessThan(1);
    return box(page, title);
  };
  const today = await help(TODAY),
    todayTitle = await info(TODAY);
  const wide = desktop(960, 540);
  const [dx, dy] = [(960 - 550) / 2, (540 - 450) / 2];
  (await help(wide)).forEach((piece, i) => {
    expect(piece.x - today[i]!.x).toBeCloseTo(dx, 1);
    expect(piece.y - today[i]!.y).toBeCloseTo(dy, 1);
  });
  expect((await info(wide)).x - todayTitle.x).toBeCloseTo(dx, 1);
  // Leaving: the panel reports closed only after every piece has left this wider view.
  await page.getByRole('button', { name: 'BACK', exact: true }).click();
  await expect.poll(async () => (await state(page)).infoClosed, { timeout: 20000 }).toBeTruthy();
  const offView = await page.locator('.tank-info-piece').evaluateAll((pieces) =>
    pieces
      .filter((piece) => piece.getAttribute('data-info-piece') !== 'TankImage_mc')
      .every((piece) => {
        const parts = [...piece.querySelectorAll('*')].map((node) => node.getBoundingClientRect());
        return parts.every((r) => r.right <= 0 || r.bottom <= 0 || r.left >= 960 || r.top >= 540);
      }),
  );
  expect(offView).toBe(true);
  expect(errors).toEqual([]);
});
