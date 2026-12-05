import { FieldVisit } from '../src/game/core/field-visit';
import { expect, test } from 'bun:test';
import { EditSliderState } from '../src/game/core/edit-slider';
import { World, emptyInput } from '../src/game/simulation/world';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import { normalizeDesign } from '../src/game/simulation/design-stats';
import { playerHealth } from '../src/game/simulation/play-stats';
import { collectBubble } from '../src/game/simulation/pickups';

test('edit variants use compact, large and hidden map geometry', () => {
  const state = new EditSliderState();
  expect(state.x).toBe(-504.05);
  state.trigger(0, 1);
  expect(state.enabled).toBe(false);
  for (const [mode, frame, y, width, firstX] of [
    [1, 2, 124, 122, -92],
    [2, 3, 304, 401.45, -346.45],
    [3, 1, 54, 24, 6],
  ]) {
    state.trigger(1, mode as 1 | 2 | 3);
    expect([state.layout.frame, state.y, state.layout.bounds.width]).toEqual([frame, y, width]);
    state.advance();
    expect(state.x).toBeCloseTo(firstX, 8);
  }
});
test('edit motion scales its speed by remaining distance and keeps the final movement', () => {
  const state = new EditSliderState();
  state.trigger(1, 1);
  state.advance();
  const first = state.x;
  state.advance();
  expect(state.x - first).toBeCloseTo((40 * (24 - first)) / 156, 8);
  for (let i = 0; i < 80; i++) state.advance();
  expect(state.tween).toBe(-1);
  expect(state.x).toBeGreaterThan(24);
  expect(state.x).toBeLessThan(24.27);
  state.hide();
  expect(state.enabled).toBe(false);
  for (let i = 0; i < 80; i++) state.advance();
  expect(state.tween).toBe(-1);
  expect(state.x).toBeLessThan(-132);
  expect(state.x).toBeGreaterThan(-132.27);
});
test('map cycling repositions a settled slider and preserves the previous trigger speed', () => {
  const state = new EditSliderState();
  state.trigger(1, 1);
  state.reflow(2);
  expect(state.mapMode).toBe(1);
  for (let i = 0; i < 80; i++) state.advance();
  state.reflow(2);
  expect([state.x, state.y, state.layout.frame]).toEqual([24, 304, 3]);
  state.hide();
  state.advance();
  expect(state.x).toBe(-16); // Reflow changes the variant, not the previous 40px trigger speed.
});
test('clearing and reentering fields trigger the slider, crossings keep its clock, pause freezes it', () => {
  const world = new World([], [STARTER, STARTER], 50);
  expect(world.editSlider.enabled).toBe(false);
  world.field.cleared = false;
  world.fieldVisit = new FieldVisit();
  world.step(emptyInput());
  expect(world.canEdit).toBe(true);
  world.jump({ x: 1, y: 0 });
  const x = world.editSlider.x;
  world.step(emptyInput());
  expect(world.editSlider.x).not.toBe(x);
  expect(world.canEdit).toBe(false);
  world.pause();
  const paused = world.editSlider.x;
  world.step(emptyInput());
  expect(world.editSlider.x).toBe(paused);
  world.resume();
  for (let i = 0; i < 150 && world.mode === 'transit'; i++) world.step(emptyInput());
  world.jump({ x: -1, y: 0 });
  expect(world.editSlider.tween).toBe(1);
  for (let i = 0; i < 150 && world.mode === 'transit'; i++) world.step(emptyInput());
  expect(world.canEdit).toBe(true);
  expect(world.editSlider.atRest).toBe(true);
});
// An in-run edit changes the build and nothing else (maintainer, 2026-12-03): growth stays, health
// keeps its number, and the maximum becomes the new build's player health.
const avatar = (name: string) => AVATARS.find((a) => a.name === name)!;
const striker = avatar('Striker'), // player health 93
  assassin = avatar('Assassin'), // 180
  insidious = avatar('Insidious'); // 62
test('the builds the edit tests use have the player health they are named for', () => {
  expect([striker, assassin, insidious].map(playerHealth)).toEqual([93, 180, 62]);
});
test('editing replaces the current progression tank and keeps growth', () => {
  const world = new World([], [STARTER, striker], 50);
  world.growth = 83;
  const replacement = { ...assassin, id: 'replacement', name: 'Edited Tank' };
  world.editPlayer(replacement);
  // The World keeps its own normalised copy (a door), so compare by value.
  expect(world.player.design).toEqual(normalizeDesign(replacement));
  expect(world.growth).toBe(83);
  expect(world.progression.level).toBe(1);
  expect(world.progression.history[1]).toBe(world.player.design);
});
test('an edit to a build with a higher maximum keeps the health number, so the percentage drops', () => {
  const world = new World([], [STARTER, striker], 50);
  world.player.life = 70;
  world.growth = 83;
  world.editPlayer(assassin);
  expect([world.player.life, world.player.maxLife]).toEqual([70, 180]);
  expect(world.growth).toBe(83);
});
test('an edit to a build with a lower maximum, still above the health, keeps the number', () => {
  const world = new World([], [STARTER, assassin], 50);
  world.player.life = 70;
  world.growth = 83;
  world.editPlayer(striker);
  expect([world.player.life, world.player.maxLife]).toEqual([70, 93]);
  expect(world.growth).toBe(83);
});
test('an edit to a build whose maximum is below the health caps it at that maximum', () => {
  // The cap is an unconfirmed reading of the decision (plan, section K).
  const world = new World([], [STARTER, assassin], 50);
  // The first edit opens the secondary help; the second is accepted behind it only while the edit
  // flow's pause is there, as the shell leaves it (`World.acceptsEdit`).
  world.pause();
  world.player.life = 150;
  world.growth = 83;
  world.editPlayer(striker);
  expect([world.player.life, world.player.maxLife]).toEqual([93, 93]);
  expect(world.growth).toBe(83);
  world.editPlayer(insidious);
  expect([world.player.life, world.player.maxLife]).toEqual([62, 62]);
});
test('an edit right after an upgrade changes nothing but the build', () => {
  const world = new World([], [], 50);
  world.growth = 50;
  world.step(emptyInput());
  expect(world.mode).toBe('upgrade');
  world.selectUpgrade(insidious);
  collectBubble(world, 7);
  expect([world.player.life, world.player.maxLife, world.growth]).toEqual([62, 62, 7]);
  world.editPlayer(assassin);
  expect(world.player.design).toEqual(normalizeDesign(assassin));
  expect([world.player.life, world.player.maxLife, world.growth]).toEqual([62, 180, 7]);
  expect(world.progression.level).toBe(1);
});
test('an edit at full health to a bigger build leaves the health at its old number', () => {
  const world = new World([], [STARTER, striker], 50);
  expect(world.player.life).toBe(93);
  world.editPlayer(assassin);
  expect([world.player.life, world.player.maxLife]).toEqual([93, 180]);
});
