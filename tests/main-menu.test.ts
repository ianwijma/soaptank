import { expect, test } from 'bun:test';
import { MAIN_MENU, MainMenuMotion } from '../src/game/core/main-menu';
import { displayAlpha } from '../src/game/core/display-values';
import { menuTarget, SAVED_MENU_CONTROLS } from '../src/game/core/menu-hit';

/** The stage's width, and the middle of it a phone held upright shows (`--upright-zoom`). */
const STAGE_WIDTH = 550;
const UPRIGHT_WIDTH = 300;

function advance(menu: MainMenuMotion, frames: number) {
  for (let i = 0; i < frames; i++) menu.advance();
}
test('main-menu controls fade while parked and restore on countdown frame96', () => {
  const menu = new MainMenuMotion();
  expect(menu).toMatchObject({ age: 0, parked: true, titleAlpha: 1, controlAlpha: 0 });
  menu.advance();
  expect(menu.controlAlpha).toBe(12 / 256);
  advance(menu, 94);
  expect(menu.parked).toBe(true);
  expect(menu.controlAlpha).toBeGreaterThanOrEqual(1);
  menu.advance();
  expect(menu.parked).toBe(false);
  expect(menu.age).toBe(96);
  expect(menu.titleAlpha).toBe(1);
});
test('Settings begins fading immediately but lock actions for31 Run calls', () => {
  const menu = new MainMenuMotion();
  advance(menu, 96);
  const alpha = menu.controlAlpha;
  expect(menu.open()).toBe(true);
  expect(menu.busy).toBe(true);
  expect(menu.open()).toBe(false);
  expect(menu.back()).toBe(false);
  menu.advance();
  expect(menu.controlAlpha).toBe(displayAlpha(alpha - 0.05));
  expect(menu.titleAlpha).toBe(displayAlpha(0.95));
  advance(menu, 29);
  expect(menu).toMatchObject({ parked: false, busy: true });
  expect(menu.controlAlpha).toBeLessThanOrEqual(0);
  menu.advance();
  expect(menu).toMatchObject({ parked: true, busy: false });
  const age = menu.age,
    before = menu.titleAlpha;
  expect(menu.back()).toBe(true);
  expect(menu.parked).toBe(false);
  expect(menu.age).toBe(age);
  menu.advance();
  expect(menu.titleAlpha).toBe(displayAlpha(before + 0.05));
  advance(menu, 30);
  expect(menu.titleAlpha).toBeGreaterThanOrEqual(1);
});
test('Play glow keeps floating-point overshoot/reversal and continues behind overlays', () => {
  const menu = new MainMenuMotion();
  advance(menu, 39);
  expect(menu.glowStrength).toBeCloseTo(1.95);
  menu.advance();
  expect(menu.glowStrength).toBeGreaterThan(2);
  menu.advance();
  expect(menu.glowStrength).toBeCloseTo(1.95);
  advance(menu, 55);
  menu.open();
  const before = menu.glowStrength;
  menu.advance();
  expect(menu.glowStrength).not.toBe(before);
});
test('numeric registrations preserve authored placement/scale and stable symbol identities', () => {
  expect(MAIN_MENU.background).toBe(487);
  expect(MAIN_MENU.title.symbol).toBe(545);
  expect(MAIN_MENU.title.matrix.tx / 20).toBe(55.3);
  // The fifth is the Profiles button of step 6 (a stand-in, not in the original artwork: its id is
  // an invented 900); the four authored ones are where and what they always were.
  // The sixth is the Test arena button of step 8, a stand-in too (an invented 902; New game has 901).
  // The seventh is the Workshop button of step 9 (decision 150), a stand-in as well (an invented 903).
  expect(MAIN_MENU.controls.map((p) => p.symbol)).toEqual([492, 494, 496, 500, 900, 902, 903]);
  expect(MAIN_MENU.controls.map((p) => p.name)).toEqual([
    'play_btn',
    'settings_btn',
    'partsPacks_btn',
    'enemyCreator_btn',
    'profiles_btn',
    'arena_btn',
    'workshop_btn',
  ]);
  expect(MAIN_MENU.controls[0].matrix.a).toBe(3.399993896484375);
  expect(MAIN_MENU.controls[0].matrix.tx / 20).toBe(207.85);
});
test('the Profiles button mirrors Settings across Play, at the same size', () => {
  const [play, settings, , , profiles] = MAIN_MENU.controls;
  const middle = (p: (typeof MAIN_MENU.controls)[number]) => ({
    x: p.matrix.tx / 20 + (p.bounds.x + p.bounds.width / 2) * p.matrix.a,
    y: p.matrix.ty / 20 + (p.bounds.y + p.bounds.height / 2) * p.matrix.d,
  });
  const centre = middle(play);
  // Lower right of Play where Settings is lower left: the same height, the same distance.
  expect(middle(profiles).y).toBeCloseTo(middle(settings).y, 5);
  expect(middle(profiles).x - centre.x).toBeCloseTo(centre.x - middle(settings).x, 1);
  expect(profiles.bounds).toEqual(settings.bounds);
});
test('the Test arena button sits under Play, in the row of Settings, clear of New game', () => {
  const middle = (p: (typeof MAIN_MENU.controls)[number]) => ({
    x: p.matrix.tx / 20 + (p.bounds.x + p.bounds.width / 2) * p.matrix.a,
    y: p.matrix.ty / 20 + (p.bounds.y + p.bounds.height / 2) * p.matrix.d,
  });
  const [play, settings] = MAIN_MENU.controls;
  const arena = MAIN_MENU.controls[5];
  expect(middle(arena).x).toBeCloseTo(middle(play).x, 1);
  expect(middle(arena).y).toBeCloseTo(middle(settings).y, 5);
  const bottom = arena.matrix.ty / 20 + arena.bounds.height;
  expect(bottom).toBeLessThan(MAIN_MENU.newGame.matrix.ty / 20);
  expect(bottom - arena.bounds.height).toBeGreaterThan(
    play.matrix.ty / 20 + play.bounds.height * play.matrix.d,
  );
  expect(menuTarget(middle(arena), SAVED_MENU_CONTROLS)).toEqual({ name: 'arena_btn' });
});
test('the Workshop button sits in the row of Settings, as far left of it as Settings is of the arena', () => {
  const middle = (p: (typeof MAIN_MENU.controls)[number]) => ({
    x: p.matrix.tx / 20 + (p.bounds.x + p.bounds.width / 2) * p.matrix.a,
    y: p.matrix.ty / 20 + (p.bounds.y + p.bounds.height / 2) * p.matrix.d,
  });
  const [, settings, library, , , , workshop] = MAIN_MENU.controls;
  expect(workshop.name).toBe('workshop_btn');
  // The same row and size as Settings, to its left.
  expect(middle(workshop).y).toBeCloseTo(middle(settings).y, 5);
  expect(workshop.bounds).toEqual(settings.bounds);
  const right = workshop.matrix.tx / 20 + workshop.bounds.width;
  expect(right).toBeLessThan(settings.matrix.tx / 20);
  // A phone held upright shows only the middle 300 of the stage's 550 pixels (`--upright-zoom`):
  // the button must lie inside it, or it is cut off there. (So its gap to Settings is narrower than
  // the one between Settings and the arena button. UNCONFIRMED place.)
  const uprightLeft = (STAGE_WIDTH - UPRIGHT_WIDTH) / 2;
  expect(workshop.matrix.tx / 20).toBeGreaterThanOrEqual(uprightLeft);
  for (const control of MAIN_MENU.controls)
    expect(control.matrix.tx / 20 + control.bounds.width).toBeLessThanOrEqual(
      STAGE_WIDTH - uprightLeft,
    );
  // Under My tanks, clear of it and of New game (which stands under Play, from x 210).
  const bottom = workshop.matrix.ty / 20 + workshop.bounds.height;
  expect(bottom).toBeLessThan(MAIN_MENU.newGame.matrix.ty / 20);
  expect(workshop.matrix.ty / 20).toBeGreaterThan(
    library.matrix.ty / 20 + library.bounds.y + library.bounds.height * library.matrix.d,
  );
  expect(workshop.matrix.tx / 20 + workshop.bounds.width).toBeLessThan(
    MAIN_MENU.newGame.matrix.tx / 20,
  );
  // A press in its middle is the Workshop button, with or without a saved run.
  expect(menuTarget(middle(workshop), SAVED_MENU_CONTROLS)).toEqual({ name: 'workshop_btn' });
  expect(menuTarget(middle(workshop))).toEqual({ name: 'workshop_btn' });
});
