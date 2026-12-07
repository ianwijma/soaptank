import { expect, test } from 'bun:test';
import { StageRuntime } from '../src/game/services/stage-runtime';
import { UpgradeMenu } from '../src/game/services/upgrade-menu';
import { World, emptyInput } from '../src/game/simulation/world';
import { STARTER } from '../src/game/data/catalog';
import { normalizeDesign } from '../src/game/simulation/design-stats';

test('one menu clock survives child visits and reverses before completion', () => {
  const stage = new StageRuntime();
  let completed = 0;
  const menu = new UpgradeMenu(stage, () => completed++);
  stage.advance(100);
  expect(menu.motion.counter).toBe(5);
  menu.motion.showChild('creator');
  for (let i = 0; i < 6; i++) stage.advance(100);
  expect(menu.motion.counter).toBe(35);
  expect(menu.motion.cardInputEnabled).toBe(false);
  menu.motion.showChild('creator');
  stage.advance(80);
  expect(menu.motion.counter).toBe(39);
  menu.motion.returnToOffers();
  expect(menu.motion.bottomInputEnabled).toBe(true);
  expect(menu.motion.progressFraction).toBe(1);
  menu.motion.beginClosing();
  stage.advance(20);
  expect(menu.motion.counter).toBe(38);
  expect(menu.motion.cardInputEnabled).toBe(false);
  expect(menu.motion.bottomInputEnabled).toBe(true);
  for (let i = 0; i < 7; i++) stage.advance(100);
  stage.advance(80);
  expect(menu.motion.counter).toBe(-1);
  expect(completed).toBe(0);
  expect(menu.motion.foregroundAlpha).toBeLessThan(0);
  stage.advance(20);
  expect(completed).toBe(1);
  stage.advance(100);
  menu.complete();
  expect(completed).toBe(1);
});

test('direct creator/confirmation completion skips reversal and releases its subscription', () => {
  const stage = new StageRuntime();
  let completed = 0;
  const menu = new UpgradeMenu(stage, () => completed++);
  stage.advance(100);
  menu.motion.showChild('creator');
  const counter = menu.motion.counter;
  menu.complete();
  stage.advance(100);
  expect(completed).toBe(1);
  expect(menu.motion.counter).toBe(counter);
  expect(menu.motion.closing).toBe(false);
});

test('card placement is synchronous and keeps the attached menu until Destroy', () => {
  const world = new World([], [], 1);
  world.secondaryHelpSeen = true;
  let opened = 0;
  world.onUpgradeMenuOpen = () => {
    expect(world.mode).toBe('upgrade');
    expect(world.progression.level).toBe(1);
    opened++;
  };
  world.growth = world.growthLength;
  world.step(emptyInput());
  const before = world.player;
  const offer = world.offers[0];
  expect(opened).toBe(1);
  expect(world.placeUpgrade(offer)).toBe(true);
  expect(world.player).not.toBe(before);
  // The World keeps its own normalised copy of the chosen design (a door), so compare by value.
  expect(world.player.design).toEqual(normalizeDesign(offer));
  expect(world.progression.history[1]).toBe(world.player.design);
  expect(world.mode).toBe('upgrade');
  expect(world.offers).toContain(offer);
  world.finishUpgrade();
  expect(world.mode).toBe('playing');
  expect(world.offers).toEqual([]);
  expect(world.placeUpgrade(STARTER)).toBe(false);
});

test('PlaceAvatar secondary help can overwrite the shared return mode during card reversal', () => {
  const world = new World([], [], 1);
  world.growth = world.growthLength;
  world.step(emptyInput());
  const secondary = { ...STARTER, parts: [...STARTER.parts, { ...STARTER.parts[1], type: 3010 }] };
  expect(world.placeUpgrade(secondary)).toBe(true);
  expect(world.mode).toBe('upgrade');
  expect(world.secondaryHelpSeen).toBe(true);
  world.finishUpgrade();
  expect(world.mode).toBe('secondary-help');
  world.closeSecondaryHelp();
  expect(world.mode).toBe('playing');
});

// Replaces "browser menu preserves null slots until preview completion and reuses a partial menu
// after creator return" (plan, "Tests retired or rewritten", row H6): the menu holds no tanks any
// more, so what is left of it is its input. A child screen turns it off, a return from the
// creator gives it back, and the screen is told of each change.
test('the menu takes input again after a child screen, and tells the screen of each change', () => {
  const stage = new StageRuntime();
  const menu = new UpgradeMenu(stage, () => {});
  let told = 0;
  menu.subscribe(() => told++);
  const revision = menu.snapshot();
  // The screen's controls take no input until the opening has run (counter 38): that is the gate.
  expect(menu.motion.bottomHandlersAttached).toBe(false);
  expect(menu.motion.bottomInputEnabled).toBe(false);
  for (let i = 0; i < 8; i++) stage.advance(100);
  expect(menu.motion.bottomHandlersAttached).toBe(true);
  expect(menu.motion.bottomInputEnabled).toBe(true);
  expect(menu.motion.cardInputEnabled).toBe(true);
  menu.showChild('creator');
  expect(menu.motion.cardInputEnabled).toBe(false);
  expect(menu.motion.bottomInputEnabled).toBe(false);
  stage.advance(100);
  stage.advance(100);
  // Returning twice (two `returnToOffers` after the editor was shown) changes nothing more.
  menu.showChild('creator');
  menu.returnToOffers();
  menu.returnToOffers();
  expect(menu.motion.cardInputEnabled).toBe(true);
  expect(menu.motion.bottomInputEnabled).toBe(true);
  expect(menu.motion.counter).toBe(39);
  expect(told).toBe(4);
  expect(menu.snapshot()).toBe(revision + 4);
  expect(menu.beginClosing()).toBe(true);
  menu.complete();
});

// Replaces "selection removes both card handlers while bottom input remains live during closing":
// a pick closes the menu once, the cards take no more input, a second pick is refused, and the
// bottom controls stay live while it fades out.
test('a pick begins the closing once: card input goes off, bottom input stays live', () => {
  const stage = new StageRuntime();
  let completed = 0;
  const menu = new UpgradeMenu(stage, () => completed++);
  expect(menu.motion.bottomInputEnabled).toBe(false);
  for (let i = 0; i < 8; i++) stage.advance(100);
  expect(menu.motion.bottomInputEnabled).toBe(true);
  expect(menu.motion.cardInputEnabled).toBe(true);
  expect(menu.beginClosing()).toBe(true);
  expect(menu.motion.cardInputEnabled).toBe(false);
  expect(menu.beginClosing()).toBe(false);
  expect(menu.motion.bottomInputEnabled).toBe(true);
  expect(completed).toBe(0);
  menu.complete();
  expect(completed).toBe(1);
});
