import { describe, expect, test } from 'bun:test';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { fieldBaseRadius, fieldRadius } from '../src/game/core/field-radius';
import type { Field } from '../src/game/core/types';
import { ENEMIES } from '../src/game/data/catalog';
import { Random } from '../src/game/core/math';
import { fitsInField } from '../src/game/simulation/arena';
import { beamWallDistance } from '../src/game/simulation/beams';
import { createTank } from '../src/game/simulation/tank';
import { moveActor } from '../src/game/simulation/actor-movement';

const field = (scale: number, boss = false): Field => ({
  col: 0,
  row: 0,
  scale,
  enemies: [],
  cleared: true,
  boss,
  tutorial: 0,
});

describe('field radius', () => {
  test('every field kind keeps today’s radius', () => {
    expect(fieldBaseRadius(field(1))).toBe(FIELD_RADIUS);
    expect(fieldBaseRadius(field(1, true))).toBe(FIELD_RADIUS);
    expect(fieldRadius(field(1))).toBe(FIELD_RADIUS);
    expect(fieldRadius(field(0.5, true))).toBe(FIELD_RADIUS * 0.5);
  });

  test('a bare scale reads as a normal field of that scale', () => {
    expect(fieldRadius(2)).toBe(fieldRadius(field(2)));
  });

  test('a field of another size changes the beam reach and the spawn fit', () => {
    expect(beamWallDistance({ x: 0, y: 0 }, 0, field(1), 1)).toBeGreaterThan(FIELD_RADIUS);
    expect(beamWallDistance({ x: 0, y: 0 }, 0, field(0.5), 1)).toBeLessThan(FIELD_RADIUS);
    const design = ENEMIES[0];
    const edge = { x: FIELD_RADIUS * 0.9, y: 0 };
    expect(fitsInField(design, edge, field(1))).toBe(true);
    expect(fitsInField(design, edge, field(0.5))).toBe(false);
  });

  test('an actor outside a small field turns where a large one lets it go on', () => {
    const outside = (scale: number) => {
      const tank = createTank(1, ENEMIES[0], 'enemy', FIELD_RADIUS * 0.7, 0);
      tank.rotation = 0;
      tank.movement.frames = 0;
      moveActor(tank, field(scale), new Random(1));
      return tank.movement.safety;
    };
    expect(outside(0.5)).toBe(true);
    expect(outside(1)).toBe(false);
  });
});
