import { describe, expect, test } from 'bun:test';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import type { Projectile, TankDesign, TankPart } from '../src/game/core/types';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { emptyInput, World } from '../src/game/simulation/world';
import { createTank } from '../src/game/simulation/tank';
import { tickGuns } from '../src/game/simulation/weapons';
import { importActorFixtures } from './fixtures/actor-attachments';
import { setFieldFixtureLayout } from './fixtures/field-layout';

// Decision 180 and 186 follow-ups: an enemy's Seeker Flak shoots down player seekers, and the
// arena's "enemy fire off" switch stops every offensive enemy part, not only its shots.

const base = AVATARS[0];
const bubble = base.parts.find((p) => Math.floor(p.type / 1000) === 1)!;
const part = (type: number, key: string): TankPart => ({ ...bubble, key, type, twin: '' });
const design = (types: number[], id = 'e1'): TankDesign => ({
  ...base,
  id,
  avatar: false,
  sourceCode: undefined,
  parts: [bubble, ...types.map((type, i) => part(type, `w${i}`))],
});
const HUGE = 1e6;
function arena() {
  const world = new World([], [STARTER], 2, undefined, undefined, undefined, undefined, true);
  world.player.life = world.player.maxLife = HUGE;
  return world;
}
function spawn(world: World, types: number[], at = { x: 100, y: 0 }) {
  const enemy = world.spawnEnemy(design(types), at);
  enemy.movement.stationary = true;
  enemy.life = enemy.maxLife = HUGE;
  return enemy;
}
const shot = (over: Partial<Projectile>) =>
  createProjectile(1000 + Math.floor(Math.random() * 1e6), {
    owner: -1,
    enemy: true,
    kind: 'shell',
    symbol: 1721,
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    damage: 0,
    ...over,
  });

test("an enemy's flak burst removes a player seeker next to it", () => {
  const world = arena();
  const flak = shot({ enemy: true, kind: 'flak', symbol: 1721, x: 300, y: 0 });
  const seeker = shot({ enemy: false, kind: 'seeker', symbol: 1807, x: 330, y: 0 });
  seeker.life = Infinity;
  world.bullets.push(flak, seeker);
  world.explode(flak, 60, 2);
  expect(world.bullets.includes(seeker)).toBe(false);
});

describe('enemy fire off', () => {
  const offensive = [3002, 3003, 3006, 3007, 3016, 3019];
  /** Runs one enemy with the part and says what it did to the player, the field and the shots. */
  function effects(type: number, fire: boolean) {
    const world = arena();
    world.enemyFire = fire;
    const enemy = spawn(world, [type], { x: 100, y: 0 });
    const homing = shot({ enemy: false, kind: 'seeker', symbol: 1807, x: 100, y: -60 });
    homing.life = Infinity;
    world.bullets.push(homing);
    for (let f = 0; f < 600; f++) world.step(emptyInput());
    return {
      hurt: world.player.life < HUGE,
      stunned: world.player.status.stun > 0,
      minions: world.field.enemies.some((e) => e !== enemy && !e.dead),
      shotGone: !world.bullets.includes(homing) || homing.dead || homing.enemy,
    };
  }
  for (const type of offensive)
    test(`${type} does nothing while the switch is off, and something while it is on`, () => {
      const on = effects(type, true);
      expect(Object.values(on).some(Boolean), 'acts when on').toBe(true);
      expect(effects(type, false)).toEqual({
        hurt: false,
        stunned: false,
        minions: false,
        shotGone: false,
      });
    });

  test('4026 Spike does not hurt or push the player while the switch is off', () => {
    const life = (fire: boolean) => {
      const world = new World([], [], 3);
      world.enemyFire = fire;
      const owner = createTank(
        world.nextId(),
        {
          ...STARTER,
          id: 'E-spike',
          avatar: false,
          speed: 0,
          parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 4026, rotation: 0 }],
        },
        'enemy',
        0,
        0,
        undefined,
        undefined,
        world,
      );
      world.field.enemies = [owner];
      importActorFixtures(world);
      world.player.life = 40;
      world.player.radius = 0.1;
      Object.assign(world.player, world.muzzle(owner, owner.guns[0], 13, 6));
      setFieldFixtureLayout(world);
      world.hitTest = () => true;
      world.actorParents.sync(world);
      tickGuns(world, owner, emptyInput());
      return world.player.life;
    };
    expect(life(true)).toBeLessThan(40);
    expect(life(false)).toBe(40);
  });
});
