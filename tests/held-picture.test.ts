import { expect, test } from 'bun:test';
import type { WorldMode } from '../src/game/core/types';
import {
  HeldPicture,
  screenHoldsFlashes,
  screenHoldsPicture,
} from '../src/game/render/held-picture';

const MODES: Record<WorldMode, true> = {
  playing: true,
  stopped: true,
  transit: true,
  collapse: true,
  paused: true,
  upgrade: true,
  'secondary-help': true,
  won: true,
};
const modes = Object.keys(MODES) as WorldMode[];

test('pause, the upgrade menu and the win panel hold the picture; nothing else does', () => {
  expect(modes.filter((mode) => screenHoldsPicture(mode, false))).toEqual([
    'paused',
    'upgrade',
    'won',
  ]);
});

test('an open upgrade or edit menu holds the picture whatever the mode says', () => {
  expect(modes.filter((mode) => screenHoldsPicture(mode, true))).toEqual(modes);
});

test('only pause holds the screen flashes, so a win or upgrade flash still fades', () => {
  expect(modes.filter(screenHoldsFlashes)).toEqual(['paused']);
});

test('a running world is drawn every time', () => {
  const picture = new HeldPicture();
  expect([picture.next(false, 1, [1]), picture.next(false, 1, [1])]).toEqual(['draw', 'draw']);
});

test('a pause draws once, then keeps that picture until the world runs again', () => {
  const picture = new HeldPicture();
  picture.next(false, 1, [1]);
  expect(picture.next(true, 1, [1])).toBe('draw');
  expect(picture.next(true, 1, [1])).toBe('keep');
  expect(picture.next(false, 1, [1])).toBe('draw');
  expect(picture.next(true, 1, [1])).toBe('draw');
});

test('a held picture is rendered again after the artwork textures were swapped', () => {
  const picture = new HeldPicture();
  expect(picture.next(true, 1, [1], 0)).toBe('draw');
  expect(picture.next(true, 1, [1], 0)).toBe('keep');
  expect(picture.next(true, 1, [1], 1)).toBe('repaint');
  expect(picture.next(true, 1, [1], 1)).toBe('keep');
  expect(picture.next(true, 1, [2], 2)).toBe('draw');
});

for (const [screen, mode, menuOpen] of [
  ['the upgrade menu', 'upgrade', true],
  ['an upgrade or edit menu that is still closing', 'playing', true],
  ['the win panel', 'won', false],
] as const)
  test(`a texture swap renders the picture held behind ${screen} again`, () => {
    const picture = new HeldPicture();
    const next = (textures: number) =>
      picture.next(screenHoldsPicture(mode, menuOpen), 1, [1], textures);
    expect([next(0), next(0), next(1), next(1)]).toEqual(['draw', 'keep', 'repaint', 'keep']);
  });

test('a forgotten held picture is built again in full', () => {
  const picture = new HeldPicture();
  picture.next(true, 1, [1]);
  expect(picture.next(true, 1, [1])).toBe('keep');
  picture.forget();
  expect(picture.next(true, 1, [1])).toBe('draw');
  expect(picture.next(true, 1, [1])).toBe('keep');
});

test('a held picture is rendered again for a new resolution, built again for a new scene', () => {
  const picture = new HeldPicture();
  picture.next(true, 1, [1, 0]);
  expect(picture.next(true, 2, [1, 0])).toBe('repaint');
  expect(picture.next(true, 2, [1, 0])).toBe('keep');
  expect(picture.next(true, 2, [1.5, 0])).toBe('draw');
  expect(picture.next(true, 2, [1.5, 1])).toBe('draw');
  expect(picture.next(true, 2, [1.5, 1])).toBe('keep');
});
