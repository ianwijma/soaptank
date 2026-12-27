import { expect, test } from 'bun:test';
import { PAUSE_PROGRESS_LAST, PauseMotion } from '../src/game/core/pause-motion';
import { displayPixel, displayAlpha } from '../src/game/core/display-values';
const frames = (motion: PauseMotion, count: number) => {
  for (let i = 0; i < count; i++) motion.advance();
};

test('the menu fades out for the tank information and back in, in the recorded steps', () => {
  expect([displayPixel(0.03), displayPixel(-0.03)]).toEqual([0, 0]);
  const motion = new PauseMotion();
  frames(motion, 5);
  expect(motion.menuAlpha).toBe(1);
  motion.phase = 'info';
  frames(motion, 5);
  expect(motion.menuAlpha).toBe(0.4921875);
  frames(motion, 5);
  expect(motion.menuAlpha).toBe(-0.01171875);
  motion.phase = 'menu';
  frames(motion, 5);
  expect(motion.menuAlpha).toBe(0.4765625);
});

test('"My tank" opened while the pause still fades in comes in whole', () => {
  const motion = new PauseMotion();
  motion.advance();
  expect(motion.layerAlpha).toBe(0.046875);
  motion.phase = 'info';
  motion.advance();
  expect(motion.layerAlpha).toBe(displayAlpha(0.046875 + 0.05));
  frames(motion, 30);
  expect(motion.layerAlpha).toBeGreaterThanOrEqual(1);
  expect(motion.infoAlpha).toBeGreaterThanOrEqual(1);
  expect(motion.menuAlpha).toBeLessThanOrEqual(0);
});

test('"My tank" fades in for itself, never for the settings', () => {
  const motion = new PauseMotion();
  frames(motion, 5);
  motion.phase = 'covered';
  frames(motion, 20);
  expect([motion.menuAlpha <= 0, motion.infoAlpha]).toEqual([true, 0]);
  motion.phase = 'menu';
  motion.advance();
  expect(motion.infoAlpha).toBe(0);
  motion.phase = 'info';
  frames(motion, 20);
  expect(motion.infoAlpha).toBeGreaterThanOrEqual(1);
  motion.phase = 'menu';
  frames(motion, 20);
  expect(motion.infoAlpha).toBeLessThanOrEqual(0);
});

test('the game waits for the whole way back out', () => {
  const motion = new PauseMotion();
  frames(motion, 102);
  expect(motion.progress).toBe(39);
  motion.phase = 'closing';
  frames(motion, 40);
  expect(motion.finished).toBe(false);
  expect(motion.layerAlpha).toBeLessThanOrEqual(0);
  motion.advance();
  expect(motion.finished).toBe(true);
});

test('progress counts up to 39, holds in Info, and counts back down on close', () => {
  const motion = new PauseMotion();
  expect([motion.progress, motion.progressFraction]).toEqual([0, 0]);
  frames(motion, 20);
  expect(motion.progress).toBe(20);
  expect(motion.progressFraction).toBeCloseTo(20 / PAUSE_PROGRESS_LAST, 12);
  motion.phase = 'info';
  frames(motion, 60);
  expect([motion.progress, motion.progressFraction]).toEqual([39, 1]);
  motion.phase = 'closing';
  frames(motion, 19);
  expect(motion.progress).toBe(20);
  frames(motion, 20);
  expect(motion.progress).toBe(0);
  motion.advance();
  expect([motion.progress, motion.progressFraction]).toEqual([-1, 0]);
  expect(motion.finished).toBe(false);
  motion.advance();
  expect(motion.finished).toBe(true);
});

test('position assignments saturate signed twips and normalize nonfinite values', () => {
  expect([1e20, -1e20, NaN, Infinity, -Infinity].map(displayPixel)).toEqual([
    2147483647 / 20,
    -2147483648 / 20,
    0,
    2147483647 / 20,
    -2147483648 / 20,
  ]);
});
