import { expect, test } from 'bun:test';
import { HUD, HudState, LIFE_REST_Y, fireLayout } from '../src/game/core/hud';
import {
  BARS_MIN_WIDTH,
  BARS_PANEL_WIDTH,
  DEFAULT_HUD_LAYOUT,
  barsSlideY,
  hudLayout,
  weaponsSlideY,
} from '../src/game/core/hud-layout';
import {
  BARS_PANEL,
  NAME_GAP,
  WEAPONS_PANEL,
  barsContent,
  clipName,
  nameRoom,
} from '../src/game/core/hud-panels';
import { TANK_INFO, TankInfoMotion } from '../src/game/core/tank-info';
import { windowView } from '../src/game/core/view-geometry';

const HEIGHT = fireLayout(1).height;
const layoutAt = (width: number, height: number, kind: 'desktop' | 'phone' = 'desktop') =>
  hudLayout(windowView({ width, height, drawSize: 1 }), kind, HEIGHT);

test('the layout rectangles come from the panels as drawn', () => {
  const { bars, weapons } = DEFAULT_HUD_LAYOUT.rects;
  expect(bars).toEqual({
    x: HUD.life.x + BARS_PANEL.x,
    y: LIFE_REST_Y,
    width: BARS_PANEL.width,
    height: BARS_PANEL.height,
  });
  expect(weapons).toMatchObject({
    x: HUD.fire.x + WEAPONS_PANEL.x,
    y: HUD.fire.y + WEAPONS_PANEL.y,
    width: WEAPONS_PANEL.width,
  });
  expect(BARS_PANEL_WIDTH).toBe(BARS_PANEL.width);
});

test('the full-width bars panel keeps its drawn numbers', () => {
  expect(barsContent()).toEqual({
    panel: { x: -17.7, y: 0, width: 524.2, height: 43, radius: 7 },
    health: { x: -7.5, y: 20, width: 501.5, height: 10 },
    healthFrame: { x: -7.85, y: 19.65, width: 502.2, height: 10.7 },
    growth: { x: -7.5, y: 33, width: 501.5, height: 5 },
    growthFrame: { x: -7.85, y: 32.65, width: 502.2, height: 5.7 },
    name: { x: -5.5, y: 5.45 },
    count: { x: 492.95, y: 5.45 },
  });
});

test('a narrower panel shortens the bars and keeps the text anchored to its edges', () => {
  const full = barsContent(),
    narrow = barsContent(BARS_MIN_WIDTH),
    cut = BARS_PANEL_WIDTH - BARS_MIN_WIDTH;
  expect(narrow.panel.width).toBe(BARS_MIN_WIDTH);
  for (const part of ['health', 'healthFrame', 'growth', 'growthFrame'] as const) {
    expect(narrow[part]).toEqual({ ...full[part], width: full[part].width - cut });
    // The bar keeps its distance to the panel's right edge.
    expect(narrow.panel.x + narrow.panel.width - narrow[part].x - narrow[part].width).toBeCloseTo(
      full.panel.x + full.panel.width - full[part].x - full[part].width,
      9,
    );
  }
  expect(narrow.name).toEqual(full.name);
  expect(narrow.count).toEqual({ x: full.count.x - cut, y: full.count.y });
});

test.each([BARS_PANEL_WIDTH, 390, BARS_MIN_WIDTH])(
  'the name ends a gap before the count on a %f wide panel',
  (width) => {
    const { name, count } = barsContent(width),
      countWidth = 100;
    expect(name.x + nameRoom(width, countWidth) + NAME_GAP).toBeCloseTo(count.x - countWidth, 9);
  },
);

test('a long name is cut with an ellipsis and a fitting one is left alone', () => {
  // 10 wide per character.
  const measure = (text: string) => Array.from(text).length * 10;
  const room = nameRoom(BARS_MIN_WIDTH, 100);
  for (const long of ['W'.repeat(25), 'W'.repeat(100), '🫧'.repeat(25)]) {
    const shown = clipName(long, room, measure);
    expect(shown.endsWith('…')).toBe(true);
    expect(long.startsWith(shown.slice(0, -1))).toBe(true);
    expect(measure(shown)).toBeLessThanOrEqual(room);
    // No shorter than it has to be.
    expect(measure(shown) + 10).toBeGreaterThan(room);
  }
  expect(clipName('Hud Layout Tank', room, measure)).toBe('Hud Layout Tank');
  expect(clipName('W'.repeat(25), nameRoom(BARS_PANEL_WIDTH, 100), measure)).toBe('W'.repeat(25));
});

test('a weapon panel that shrinks mid-slide is drawn by its new height', () => {
  const tall = fireLayout(9).height;
  for (const [width, height] of [
    [550, 450],
    [1280, 720],
  ] as const) {
    const view = windowView({ width, height, drawSize: 1 });
    const old = hudLayout(view, 'desktop', tall),
      fresh = hudLayout(view, 'desktop', HEIGHT);
    for (const moved of [0, 30, 60, 100 + HEIGHT, 100 + tall]) {
      const fireY = HUD.fire.y - moved;
      expect(weaponsSlideY(old, fireY, HEIGHT)).toBe(weaponsSlideY(fresh, fireY, HEIGHT));
    }
  }
});

test('at today’s view the slide is hud.ts’s own motion', () => {
  const state = new HudState();
  const bars = { life: 1, maxLife: 1, growth: 0, growthLength: 100 };
  state.revealFire();
  for (let i = 0; i < 140; i++) {
    state.advance(bars, HEIGHT);
    expect(barsSlideY(DEFAULT_HUD_LAYOUT, state.lifeY)).toBeCloseTo(state.lifeY, 9);
    expect(weaponsSlideY(DEFAULT_HUD_LAYOUT, state.fireY, HEIGHT)).toBeCloseTo(state.fireY, 9);
  }
});

test.each([
  [550, 450, 'desktop'],
  [1280, 720, 'desktop'],
  [390, 844, 'phone'],
  [844, 390, 'phone'],
] as const)('hidden panels are off a %ix%i %s view', (width, height, kind) => {
  const layout = layoutAt(width, height, kind);
  const panelTop = barsSlideY(layout, LIFE_REST_Y + 100) + BARS_PANEL.y;
  // The upright phone is too narrow for bars at the top; the phone on its side is not.
  expect(layout.slide).toBe(kind === 'phone' && width > height ? 'top' : 'bottom');
  if (layout.slide === 'top') expect(panelTop + BARS_PANEL.height).toBeLessThanOrEqual(1e-9);
  else expect(panelTop).toBeGreaterThanOrEqual(height - 1e-9);
  const fire = weaponsSlideY(layout, HUD.fire.y - 100 - HEIGHT, HEIGHT);
  expect(fire + WEAPONS_PANEL.y + HEIGHT).toBeLessThanOrEqual(0);
});

test('the slide progress is clamped to the resting and hidden places', () => {
  const layout = layoutAt(390, 844, 'phone');
  expect(barsSlideY(layout, LIFE_REST_Y - 20)).toBe(LIFE_REST_Y + layout.offsets.bars.y);
  expect(barsSlideY(layout, LIFE_REST_Y + 300)).toBe(barsSlideY(layout, LIFE_REST_Y + 100));
  expect(weaponsSlideY(layout, HUD.fire.y + 20, HEIGHT)).toBe(HUD.fire.y);
  expect(weaponsSlideY(layout, -900, HEIGHT)).toBe(
    weaponsSlideY(layout, HUD.fire.y - 100 - HEIGHT, HEIGHT),
  );
});

const piece = (name: string) => TANK_INFO.pieces.find((p) => p.name === name)!;

test('tank information waits further out in a larger view and as authored in a smaller one', () => {
  const wide = new TankInfoMotion({ width: 950, height: 650 }).positions;
  expect(wide.Title_mc.y).toBe(TANK_INFO.out.ButtonTopOut_mc.y - 100);
  expect(wide.btnBack_mc.x).toBe(TANK_INFO.out.ButtonLeftOut_mc.x - 200);
  expect(wide.TankImage_mc.x).toBe(TANK_INFO.out.ButtonTankOut_mc.x + 200);
  const narrow = new TankInfoMotion({ width: 390, height: 450 }).positions;
  expect(narrow).toEqual(new TankInfoMotion().positions);
});

test.each([
  { width: 550, height: 450 },
  { width: 1600, height: 900 },
  { width: 390, height: 844 },
])('tank information has left a $width x $height view when it says so', (visible) => {
  const motion = new TankInfoMotion(visible);
  for (let i = 0; i < 300; i++) motion.advance();
  motion.exiting = true;
  expect(motion.finished).toBe(false);
  for (let i = 0; i < 300 && !motion.finished; i++) motion.advance();
  expect(motion.finished).toBe(true);
  const margin = { x: (visible.width - 550) / 2, y: (visible.height - 450) / 2 };
  for (const name of ['Title_mc', 'btnBack_mc', 'PrimaryWeapons_mc']) {
    const { bounds } = piece(name),
      x = motion.positions[name].x + margin.x + bounds.x,
      y = motion.positions[name].y + margin.y + bounds.y;
    expect(x + bounds.width <= 0 || y + bounds.height <= 0).toBe(true);
  }
});

test('in the pause panel (a 550x450 box, no view offset) every piece waits outside the box, rests inside it and leaves it', () => {
  const box = { width: 550, height: 450 },
    outside = (name: string, positions: Record<string, { x: number; y: number }>) => {
      const { bounds } = piece(name),
        x = positions[name].x + bounds.x,
        y = positions[name].y + bounds.y;
      return x + bounds.width <= 0 || y + bounds.height <= 0 || x >= box.width || y >= box.height;
    },
    inside = (name: string, positions: Record<string, { x: number; y: number }>) => {
      const { bounds } = piece(name),
        x = positions[name].x + bounds.x,
        y = positions[name].y + bounds.y;
      return x >= 0 && y >= 0 && x + bounds.width <= box.width && y + bounds.height <= box.height;
    };
  const motion = new TankInfoMotion(box);
  for (const { name } of TANK_INFO.pieces) expect(outside(name, motion.positions), name).toBe(true);
  for (let i = 0; i < 600; i++) motion.advance();
  for (const { name } of TANK_INFO.pieces) expect(inside(name, motion.positions), name).toBe(true);
  motion.exiting = true;
  for (let i = 0; i < 600 && !motion.finished; i++) motion.advance();
  expect(motion.finished).toBe(true);
  for (const { name } of TANK_INFO.pieces)
    if (name !== 'TankImage_mc') expect(outside(name, motion.positions), name).toBe(true);
});

test('a later view size changes where the pieces go', () => {
  const motion = new TankInfoMotion();
  motion.visible = { width: 950, height: 450 };
  motion.exiting = true;
  for (let i = 0; i < 300; i++) motion.advance();
  // The easing stops a little short of its target.
  expect(motion.positions.btnBack_mc.x).toBeLessThan(TANK_INFO.out.ButtonLeftOut_mc.x - 195);
});
