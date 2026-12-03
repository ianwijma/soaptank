import { expect, test } from 'bun:test';
import { HeldPicture } from '../src/game/render/held-picture';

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

test('a held picture is rendered again for a new resolution, built again for a new scene', () => {
  const picture = new HeldPicture();
  picture.next(true, 1, [1, 0]);
  expect(picture.next(true, 2, [1, 0])).toBe('repaint');
  expect(picture.next(true, 2, [1, 0])).toBe('keep');
  expect(picture.next(true, 2, [1.5, 0])).toBe('draw');
  expect(picture.next(true, 2, [1.5, 1])).toBe('draw');
  expect(picture.next(true, 2, [1.5, 1])).toBe('keep');
});
