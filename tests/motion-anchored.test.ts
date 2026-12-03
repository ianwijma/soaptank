import { importActorFixtures } from './fixtures/actor-attachments';
import { expect, test } from 'bun:test';
import { Graphics } from 'pixi.js';
import { SIMULATION_BOX } from '../src/game/core/constants';
import type { InputFrame, Projectile, TankDesign } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import { CUT_FRAMES, emptyPlacement, MotionHistory } from '../src/game/render/motion-history';
import {
  blendProjectile,
  MotionView,
  recordWorld,
  tetherTarget,
} from '../src/game/render/motion-view';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';

const withParts = (...types: number[]): TankDesign => ({
  ...STARTER,
  parts: [
    ...STARTER.parts,
    ...types.map((type) => ({ ...STARTER.parts[1], key: `p${type}`, type })),
  ],
});
function run(world: World) {
  const history = new MotionHistory();
  recordWorld(history, world);
  return {
    history,
    step: (input: InputFrame = emptyInput()) => {
      world.step(input);
      recordWorld(history, world);
    },
    view: (alpha: number) => new MotionView(history, world, alpha),
  };
}
const aimed = (more: Partial<InputFrame>): InputFrame => ({
  ...emptyInput(),
  aim: { x: SIMULATION_BOX.cx + 70, y: SIMULATION_BOX.cy },
  ...more,
});

test('a damage beam stays on the drawn muzzle after a short teleport', () => {
  const design = withParts(2017, 3011);
  const world = new World([], [STARTER, design], 50);
  world.player.design = design;
  world.player.guns = createTank(999, design, 'player', 0, 0).guns;
  const { history, step, view } = run(world);
  const fire = aimed({ fire: true });
  for (let i = 0; i < 4; i++) step(fire);
  const gun = world.player.guns.find((g) => g.part.type === 2017)!;
  const beam = gun.beamRef!;
  expect(beam.kind).toBe('beam');
  const before = { x: beam.x, y: beam.y };
  step(aimed({ fire: true, secondary: true }));
  expect(history.cameraCut).toBe(true);
  step(fire);
  const moved = Math.hypot(beam.x - before.x, beam.y - before.y);
  expect(moved).toBeGreaterThan(20);
  expect(moved).toBeLessThan(100);
  for (const alpha of [0, 0.5]) {
    const motion = view(alpha),
      drawn = motion.tank(world.player),
      muzzle = world.muzzle(
        drawn
          ? { ...world.player, x: drawn.x, y: drawn.y, rotation: drawn.angles[0] }
          : world.player,
        gun,
      ),
      origin = motion.bullet(beam, world.currentWrapper) ?? beam;
    expect(Math.hypot(origin.x - muzzle.x, origin.y - muzzle.y)).toBeLessThan(1);
  }
});

test('projectiles held to their owner snap for a few frames after it jumps, others blend', () => {
  const world = new World([], [], 4);
  const field = world.currentWrapper;
  const shots = (['beam', 'healBeam', 'whip', 'orbital', 'shell'] as const).map((kind) =>
    createProjectile(world.nextId(), {
      owner: world.player.uid,
      enemy: false,
      kind,
      symbol: 1721,
      x: 0,
      y: 100,
      angle: 0,
      speed: 0,
      damage: 1,
    }),
  );
  for (const shot of shots) world.addBullet(shot);
  const history = new MotionHistory();
  const frame = () => {
    for (const shot of shots) shot.x += 1;
    recordWorld(history, world);
  };
  const blended = (shot: Projectile) =>
    new MotionView(history, world, 0.5).bullet(shot, field) !== undefined;
  frame();
  frame();
  expect(shots.map(blended)).toEqual([true, true, true, true, true]);
  world.player.teleportReady = true;
  frame();
  world.player.teleportReady = false;
  for (let i = 0; i < CUT_FRAMES; i++) {
    frame();
    expect(shots.map(blended)).toEqual([false, false, false, false, true]);
  }
  frame();
  expect(shots.map(blended)).toEqual([true, true, true, true, true]);
  // A jump with no teleport flag counts too.
  world.player.x += 250;
  frame();
  expect(shots.map(blended)).toEqual([false, false, false, false, true]);
});

// The rules give field tanks no secondary guns, so the shot is fired for them here.
for (const side of ['enemy', 'ally'] as const)
  test(`a teleport part fired by an ${side} tank cuts the camera and the player`, () => {
    const design = withParts(3011);
    const world = new World([], [STARTER, design], 50);
    const other = createTank(1000, design, side, 150, 0);
    if (side === 'enemy') world.field.enemies = [other];
    else world.allies = [other];
    importActorFixtures(world);
    const gun = createTank(999, design, 'player', 0, 0).guns.find((g) => g.part.type === 3011)!;
    const { history, step, view } = run(world);
    step();
    step();
    expect(history.cameraCut).toBe(false);
    world.fireGun(other, gun, aimed({}));
    expect(other.teleportReady).toBe(false);
    recordWorld(history, world);
    expect(history.cameraCut).toBe(true);
    expect(history.cutLately(other.uid)).toBe(true);
    expect(history.cutLately(world.player.uid)).toBe(true);
    expect(view(0).tank(world.player)).toBeUndefined();
    expect(view(0).cameraLag()).toEqual({ x: 0, y: 0 });
  });

test('a moved projectile drawing is turned about its own place, then put at the blended one', () => {
  const bullet = createProjectile(1, {
    owner: 1,
    enemy: false,
    kind: 'turret',
    symbol: 0,
    x: 40,
    y: 30,
    angle: 0,
    speed: 0,
    damage: 1,
  });
  const to = { ...emptyPlacement(), x: 200, y: 100, angles: [90] };
  const centre = (draw: (drawing: Graphics) => void) => {
    const drawing = new Graphics();
    blendProjectile(drawing, bullet, to);
    draw(drawing);
    drawing.restore();
    const { minX, minY, maxX, maxY } = drawing.getLocalBounds();
    drawing.destroy();
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  };
  // A mark 10 px ahead of the shot ends up 10 px below the blended place, a quarter turn on.
  const mark = centre((d) => d.rect(bullet.x + 9, bullet.y - 1, 2, 2).fill(0xffffff));
  expect(mark.x).toBeCloseTo(200);
  expect(mark.y).toBeCloseTo(110);
  // The tether runs from the blended place to the owner: its box is centred half way.
  const owner = { x: 260, y: 140 },
    target = tetherTarget(bullet, to, owner);
  const tether = centre((d) =>
    d.moveTo(bullet.x, bullet.y).lineTo(target.x, target.y).stroke({ color: 0xffffff, width: 1 }),
  );
  expect(tether.x).toBeCloseTo(230);
  expect(tether.y).toBeCloseTo(120);
});
