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
test('a menu that is still fading out can turn back, and is free at once', () => {
  const menu = new MainMenuMotion();
  advance(menu, 96);
  menu.open();
  advance(menu, 8);
  const { controlAlpha } = menu;
  expect(controlAlpha).toBeLessThan(1);
  menu.turnBack();
  expect(menu).toMatchObject({ parked: false, busy: false });
  menu.advance();
  expect(menu.controlAlpha).toBeGreaterThan(controlAlpha);
  advance(menu, 40);
  expect(menu).toMatchObject({ parked: false, busy: false });
  expect(menu.controlAlpha).toBeGreaterThanOrEqual(1);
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
  // The fifth is the Test arena button of step 8, a stand-in (not in the original artwork: an
  // invented 902; New game has 901); the four authored ones are where and what they always were.
  // The sixth is the Workshop button of step 9 (decision 150), a stand-in as well (an invented 903).
  // (A Profiles button, an invented 900, stood between them from step 6 until decision 170.)
  // The seventh is the Enemy sources button of step 9 (workstream F, "Quick play"), a stand-in too
  // (an invented 904): Play now starts a run, and this opens the sources screen.
  expect(MAIN_MENU.controls.map((p) => p.symbol)).toEqual([492, 494, 496, 500, 902, 903, 904]);
  expect(MAIN_MENU.controls.map((p) => p.name)).toEqual([
    'play_btn',
    'settings_btn',
    'partsPacks_btn',
    'enemyCreator_btn',
    'arena_btn',
    'workshop_btn',
    'sources_btn',
  ]);
  expect(MAIN_MENU.controls[0].matrix.a).toBe(3.399993896484375);
  expect(MAIN_MENU.controls[0].matrix.tx / 20).toBe(207.85);
});
// This was the Profiles button's test; the button left with decision 170 and the Workshop button
// took the place it had, so the same rule is held for it.
test('the Workshop button mirrors Settings across Play, at the same size', () => {
  const [play, settings, , , , workshop] = MAIN_MENU.controls;
  const middle = (p: (typeof MAIN_MENU.controls)[number]) => ({
    x: p.matrix.tx / 20 + (p.bounds.x + p.bounds.width / 2) * p.matrix.a,
    y: p.matrix.ty / 20 + (p.bounds.y + p.bounds.height / 2) * p.matrix.d,
  });
  const centre = middle(play);
  // Lower right of Play where Settings is lower left: the same height, the same distance.
  expect(workshop.name).toBe('workshop_btn');
  expect(middle(workshop).y).toBeCloseTo(middle(settings).y, 5);
  expect(middle(workshop).x - centre.x).toBeCloseTo(centre.x - middle(settings).x, 1);
  expect(workshop.bounds).toEqual(settings.bounds);
});
test('the Test arena button sits under Play, in the row of Settings, clear of New game', () => {
  const middle = (p: (typeof MAIN_MENU.controls)[number]) => ({
    x: p.matrix.tx / 20 + (p.bounds.x + p.bounds.width / 2) * p.matrix.a,
    y: p.matrix.ty / 20 + (p.bounds.y + p.bounds.height / 2) * p.matrix.d,
  });
  const [play, settings] = MAIN_MENU.controls;
  const arena = MAIN_MENU.controls[4];
  expect(middle(arena).x).toBeCloseTo(middle(play).x, 1);
  expect(middle(arena).y).toBeCloseTo(middle(settings).y, 5);
  const bottom = arena.matrix.ty / 20 + arena.bounds.height;
  expect(bottom).toBeLessThan(MAIN_MENU.newGame.matrix.ty / 20);
  expect(bottom - arena.bounds.height).toBeGreaterThan(
    play.matrix.ty / 20 + play.bounds.height * play.matrix.d,
  );
  expect(menuTarget(middle(arena), SAVED_MENU_CONTROLS)).toEqual({ name: 'arena_btn' });
});
test('the Workshop button sits in the row of Settings, to the right of the Test arena button', () => {
  const middle = (p: (typeof MAIN_MENU.controls)[number]) => ({
    x: p.matrix.tx / 20 + (p.bounds.x + p.bounds.width / 2) * p.matrix.a,
    y: p.matrix.ty / 20 + (p.bounds.y + p.bounds.height / 2) * p.matrix.d,
  });
  const [, settings, , create, arena, workshop] = MAIN_MENU.controls;
  expect(workshop.name).toBe('workshop_btn');
  // The same row and size as Settings, to the right of the Test arena button, and clear of it.
  expect(middle(workshop).y).toBeCloseTo(middle(settings).y, 5);
  expect(workshop.bounds).toEqual(settings.bounds);
  expect(workshop.matrix.tx / 20).toBeGreaterThan(arena.matrix.tx / 20 + arena.bounds.width);
  // The "no key" notice of a phone held sideways reaches the left of the row, so the button is not
  // left of Settings. A phone held upright shows only the middle 300 of the stage's 550 pixels
  // (`--upright-zoom`): every button must lie inside it, or it is cut off there. UNCONFIRMED place.
  const uprightLeft = (STAGE_WIDTH - UPRIGHT_WIDTH) / 2;
  expect(workshop.matrix.tx / 20).toBeGreaterThan(settings.matrix.tx / 20);
  for (const control of MAIN_MENU.controls) {
    expect(control.matrix.tx / 20).toBeGreaterThanOrEqual(uprightLeft);
    expect(control.matrix.tx / 20 + control.bounds.width).toBeLessThanOrEqual(
      STAGE_WIDTH - uprightLeft,
    );
  }
  // Under Enemy creator (the button above it), clear of it, and above New game: the button ends at
  // y 315 and New game (x 210 to 340, so it reaches under this button) begins at y 322.
  expect(workshop.matrix.ty / 20).toBeGreaterThan(
    create.matrix.ty / 20 + create.bounds.y + create.bounds.height * create.matrix.d,
  );
  expect(workshop.matrix.ty / 20 + workshop.bounds.height * workshop.matrix.d).toBeLessThan(
    MAIN_MENU.newGame.matrix.ty / 20,
  );
  // A press in its middle is the Workshop button, with or without a saved run.
  expect(menuTarget(middle(workshop), SAVED_MENU_CONTROLS)).toEqual({ name: 'workshop_btn' });
  expect(menuTarget(middle(workshop))).toEqual({ name: 'workshop_btn' });
});
test('the Enemy sources button stands on the right of Play, above the Enemy tank creator', () => {
  const middle = (p: (typeof MAIN_MENU.controls)[number]) => ({
    x: p.matrix.tx / 20 + (p.bounds.x + p.bounds.width / 2) * p.matrix.a,
    y: p.matrix.ty / 20 + (p.bounds.y + p.bounds.height / 2) * p.matrix.d,
  });
  const [play, , , create, , , sources] = MAIN_MENU.controls;
  expect(sources.name).toBe('sources_btn');
  // The size of the other small buttons, in the column of the Enemy tank creator, clear above it.
  expect(sources.bounds).toEqual(create.bounds);
  expect(middle(sources).x).toBeCloseTo(middle(create).x, 5);
  expect(sources.matrix.ty / 20 + sources.bounds.height).toBeLessThan(create.matrix.ty / 20);
  // Clear of Play to its right, and inside the middle a phone held upright shows.
  expect(sources.matrix.tx / 20).toBeGreaterThan(
    play.matrix.tx / 20 + play.bounds.width * play.matrix.a,
  );
  const uprightLeft = (STAGE_WIDTH - UPRIGHT_WIDTH) / 2;
  expect(sources.matrix.tx / 20).toBeGreaterThanOrEqual(uprightLeft);
  expect(sources.matrix.tx / 20 + sources.bounds.width).toBeLessThanOrEqual(
    STAGE_WIDTH - uprightLeft,
  );
  // A press in its middle is the Enemy sources button, with or without a saved run.
  expect(menuTarget(middle(sources), SAVED_MENU_CONTROLS)).toEqual({ name: 'sources_btn' });
  expect(menuTarget(middle(sources))).toEqual({ name: 'sources_btn' });
});
