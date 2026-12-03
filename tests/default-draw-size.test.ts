import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DESKTOP_DRAW_SIZE,
  PHONE_DRAW_SIZE,
  PHONE_SHORT_SIDE,
  defaultDrawSize,
  isPhone,
} from '../src/game/services/default-draw-size';

const phone = { coarsePointer: true, screenWidth: 390, screenHeight: 844 };

test('a phone has a coarse pointer and a shorter side under 600', () => {
  expect(isPhone(phone)).toBe(true);
  expect(isPhone({ ...phone, screenWidth: 844, screenHeight: 390 })).toBe(true);
  expect(isPhone({ ...phone, screenWidth: 599, screenHeight: 2000 })).toBe(true);
  expect(isPhone({ ...phone, screenWidth: 600, screenHeight: 900 })).toBe(false);
  expect(isPhone({ ...phone, coarsePointer: false })).toBe(false);
});

test('the default draw size is 1 on a phone and 2 elsewhere', () => {
  expect(defaultDrawSize(phone)).toBe(PHONE_DRAW_SIZE);
  expect(PHONE_DRAW_SIZE).toBe(1);
  expect(defaultDrawSize({ coarsePointer: false, screenWidth: 1920, screenHeight: 1080 })).toBe(
    DESKTOP_DRAW_SIZE,
  );
  // A tablet is not a phone.
  expect(defaultDrawSize({ coarsePointer: true, screenWidth: 820, screenHeight: 1180 })).toBe(2);
});

const css = readFileSync(join(resolve(import.meta.dir, '..'), 'src', 'app', 'globals.css'), 'utf8');

test('globals.css repeats the same numbers for the first paint', () => {
  expect(css).toContain(`--draw-size: ${DESKTOP_DRAW_SIZE};`);
  expect(css).toContain(`--draw-size: ${PHONE_DRAW_SIZE};`);
  const limit = `${PHONE_SHORT_SIDE - 1}px`;
  expect(css).toContain(`(pointer: coarse) and (max-device-width: ${limit})`);
  expect(css).toContain(`(pointer: coarse) and (max-device-height: ${limit})`);
});
