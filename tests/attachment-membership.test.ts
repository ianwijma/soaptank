import { expect, test } from 'bun:test';
import { ArtLibrary, catalogArt } from '../src/game/core/art/art-library';
import { PoseStore } from '../src/game/core/art/pose-store';
import { hitTest } from '../src/game/core/art/tank-shapes';
import { STARTER, partById } from '../src/game/data/catalog';
import { createTank } from '../src/game/simulation/tank';
import { addTankChild, removeTankChild } from '../src/game/simulation/tank-display';

test('removed forcefield wrapper cannot contact through stale readiness or a retained clone', () => {
  const design = {
      ...STARTER,
      parts: [
        { ...STARTER.parts[0], x: 40, y: 0 },
        { ...STARTER.parts[1], key: 'field', type: 5005, x: 0, y: 0 },
      ],
    },
    tank = createTank(3, design, 'player');
  const bodySymbol = partById(design.parts[0].type)!.symbol;
  // Explicit synthetic contact leaf 99000 (a 20px square) isolates physical membership
  // through the existing shapes. It is not new field geometry. The stand-in field part has
  // no timeline here, so it contributes no shape of its own.
  const poses = new PoseStore(
    new ArtLibrary({
      leafContact: (id, x, y) =>
        id === 99000 ? Math.abs(x) <= 10 && Math.abs(y) <= 10 : undefined,
      sprites: new Map([
        [
          bodySymbol,
          {
            id: bodySymbol,
            frameCount: 1,
            placements: [
              {
                charId: 99000,
                depth: 1,
                frame: 1,
                matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
              },
            ],
          },
        ],
      ]),
    }),
  );
  // The actual live mount is removed; the forcefield's clone keeps it.
  tank.removedParts.add(design.parts[0].key);
  removeTankChild(tank, `part:${design.parts[0].key}`);
  expect(hitTest(poses, tank, 40, 0)).toBe(true);
  removeTankChild(tank, 'forcefield');
  expect(tank.forcefieldAttached).toBe(true);
  expect(tank.forcefieldReady).toBe(true);
  expect(hitTest(poses, tank, 40, 0)).toBe(false);
  addTankChild(tank, 'forcefield');
  expect(hitTest(poses, tank, 40, 0)).toBe(true);
});

test('stand-in shield film contacts only while its physical child is attached', () => {
  const poses = new PoseStore(catalogArt),
    tank = createTank(4, STARTER, 'enemy');
  for (const part of tank.design.parts) removeTankChild(tank, `part:${part.key}`);
  tank.shield = 100;
  expect(hitTest(poses, tank, 0, 0)).toBe(false);
  addTankChild(tank, 'shield-film');
  expect(hitTest(poses, tank, 0, 0)).toBe(true);
  // The stand-in impact child has no contact geometry of its own.
  addTankChild(tank, 'shield-hit');
  removeTankChild(tank, 'shield-film');
  expect(tank.shield).toBe(100);
  expect(hitTest(poses, tank, 0, 0)).toBe(false);
});
