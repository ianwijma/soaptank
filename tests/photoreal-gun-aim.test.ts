import { expect, test } from 'bun:test';
import { importAvatarFixture } from '../tools/fixtures/avatar-attachments';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STARTER } from '../src/game/data/catalog';
import { WEAPONS } from '../src/game/data/weapons';
import { World } from '../src/game/simulation/world';
import { createTank } from '../src/game/simulation/tank';
import { forEachCollar } from '../src/game/render/photoreal/collars';
import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
} from '../src/game/render/tank-film-hook';

// Decision 234: the front of a drawn gun is the direction the rules fire it, for every weapon with
// a model, on a tank whose guns are fixed to the body and on one whose guns turn apart from it.
// Every model's barrel points along +x (checked against the glb files by the table below); so the
// drawn front is the collar heading, the fire direction the angle of the shots `spawnVolley` makes.

const DEG = Math.PI / 180;
const models = JSON.parse(
  readFileSync(join(import.meta.dir, '../public/photoreal/gun-models.json'), 'utf8'),
) as { models: Record<string, unknown> };
const TYPES = Object.keys(models.models)
  .map(Number)
  // The orbitals circle their tank and the Sapper Drone's shot homes on its target: no barrel line.
  .filter((type) => type !== 4010 && type !== 5006 && type !== 4012);

const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;

/** The drawn front of a gun of `type`, in degrees: the collar heading the film layer uses. */
function drawnFront(type: number, bodyDegrees: number, partAngleDegrees: number): number {
  const turn = bodyDegrees * DEG,
    matrix: FilmMatrix = {
      a: Math.cos(turn),
      b: Math.sin(turn),
      c: -Math.sin(turn),
      d: Math.cos(turn),
      tx: 100,
      ty: 50,
    },
    circles = new Float64Array(FILM_STRIDE);
  circles[FILM_X] = 5;
  circles[FILM_Y] = -3;
  circles[FILM_R] = 10;
  circles[FILM_PART] = 1;
  circles[FILM_TYPE] = type;
  circles[FILM_ANGLE] = partAngleDegrees * DEG;
  circles[FILM_ALPHA] = 1;
  let heading = NaN;
  forEachCollar(matrix, circles, 1, (place) => (heading = place.heading));
  return heading / DEG;
}

/** The direction the rules fire the centre barrel of `type`, in degrees. */
function firedFront(type: number, bodyDegrees: number, partAngleDegrees: number): number {
  const world = new World([], [], 7);
  world.rng.int = () => 0;
  const tank = createTank(
    world.nextId(),
    { ...STARTER, parts: [STARTER.parts[0], { ...STARTER.parts[1], type, x: 0, y: 0 }] },
    // The 4xxx weapons belong to enemy tanks, the 7xxx ones to allies.
    type >= 7000 ? 'ally' : type >= 4000 && type < 5000 ? 'enemy' : 'player',
  );
  importAvatarFixture(world);
  tank.rotation = bodyDegrees;
  const gun = tank.guns[0]!;
  gun.angle = partAngleDegrees;
  const spec = WEAPONS[type];
  const expected = bodyDegrees + partAngleDegrees;
  if (!spec) return expected;
  const before = world.bullets.length;
  world.spawnVolley(tank, gun, spec);
  const shots = world.bullets.slice(before);
  if (shots.length === 0) return expected;
  // The centre barrel: the shot nearest the gun's own angle.
  let best = shots[0]!.angle;
  for (const shot of shots)
    if (Math.abs(wrap(shot.angle - expected)) < Math.abs(wrap(best - expected))) best = shot.angle;
  return best;
}

for (const [name, body, part] of [
  ['a fixed-gun tank (body turned, guns at their mount angle)', 33, 0],
  ['a turning-gun tank (guns aimed apart from the body)', -70, 125],
] as const)
  test(`every weapon's drawn front is its fire direction on ${name}`, () => {
    const wrong: string[] = [];
    for (const type of TYPES) {
      const drawn = drawnFront(type, body, part),
        fired = firedFront(type, body, part);
      if (Math.abs(wrap(drawn - fired)) > 3) wrong.push(`${type}: drawn ${drawn} fired ${fired}`);
    }
    expect(wrong).toEqual([]);
    expect(TYPES.length).toBeGreaterThan(60);
  });

test('a 5 Spread points along its centre barrel, not its first emitter', () => {
  expect(drawnFront(2008, 0, 0)).toBeCloseTo(0);
  expect(drawnFront(2016, 0, 0)).toBeCloseTo(0);
});
