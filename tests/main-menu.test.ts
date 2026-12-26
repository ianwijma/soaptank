import { expect, test } from 'bun:test';
import { MainMenuMotion } from '../src/game/core/main-menu';
import { displayAlpha } from '../src/game/core/display-values';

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
