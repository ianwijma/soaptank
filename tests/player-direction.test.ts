import { expect, test } from 'bun:test';
import { movementTurn } from '../src/game/simulation/player-direction';

test('movement direction keeps opposite-side ties and clamps small differences', () => {
  const turn = (rotation: number, velocity: { x: number; y: number }) =>
    movementTurn(rotation, velocity, 0.25);
  expect(turn(0, { x: -6, y: 0 })).toBe(1.5);
  expect(turn(90, { x: 0, y: -6 })).toBe(1.5);
  expect(turn(-90, { x: 0, y: 6 })).toBe(-1.5);
  expect(turn(0, { x: 0, y: 0 })).toBe(0);
  expect(turn(89.9, { x: 0, y: 6 })).toBeCloseTo(0.1);
  expect(turn(-89.9, { x: 0, y: -6 })).toBeCloseTo(-0.1);
});
