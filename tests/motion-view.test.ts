import { importActorFixtures } from './fixtures/actor-attachments';
import { expect, test } from 'bun:test';
import { BackgroundParticles } from '../src/game/core/main-background';
import { projectilePolygons } from '../src/game/core/art/projectile-art';
import { SIMULATION_BOX } from '../src/game/core/constants';
import type { InputFrame, Projectile, TankDesign, Vec } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import { fieldPoint, plainTransforms } from '../src/game/render/field-transform';
import { FieldUnderAvatarView } from '../src/game/render/field-under-avatar-view';
import { particleParallax } from '../src/game/render/main-background-view';
import { CAMERA_SNAP_DISTANCE, MotionHistory } from '../src/game/render/motion-history';
import { drawnAngle, MotionView, recordWorld, tetherTarget } from '../src/game/render/motion-view';
import { TacticalHudView } from '../src/game/render/tactical-hud-view';
import { hudSkin } from '../src/game/render/hud-skin';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { spawnPickups } from '../src/game/simulation/pickups';
import { createTank } from '../src/game/simulation/tank';
import { World, emptyInput } from '../src/game/simulation/world';
import { movementFrom } from '../src/game/core/movement';

const ALPHAS = [0, 0.5, 0.99];
const walk = (more: Partial<InputFrame> = {}): InputFrame => ({
  ...emptyInput(),
  ...movementFrom({ right: true }),
  ...more,
});
function run(world = new World([], [], 4)) {
  const history = new MotionHistory();
  const step = (input = walk()) => {
    world.step(input);
    recordWorld(history, world);
  };
  recordWorld(history, world);
  return { world, history, step, view: (alpha: number) => new MotionView(history, world, alpha) };
}
const near = (actual: Vec, expected: Vec, tolerance = 0.11) => {
  expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(tolerance);
};
const lerp = (from: Vec, to: Vec, t: number) => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
});

/** Where the bubble under the avatar lands, in the renderer root's pixels. */
function bubble(world: World, view: MotionView) {
  const field = world.currentWrapper,
    read = world.fieldDisplays.read(field),
    under = new FieldUnderAvatarView(read);
  under.update(read, view.field(field), view.avatarUnder(field));
  const point = under.under.toGlobal({ x: 0, y: 0 });
  const result = { x: point.x, y: point.y };
  under.destroy();
  return result;
}

test('the bubble under the player stays with the player at every alpha', () => {
  const { world, step, view } = run();
  for (let i = 0; i < 15; i++) step();
  expect(Math.abs(world.player.velocity.x)).toBeGreaterThan(3);
  for (const alpha of [...ALPHAS, 1]) near(bubble(world, view(alpha)), view(alpha).avatar(), 0.2);
  // Without the blended local pose the bubble runs ahead.
  const field = world.currentWrapper,
    read = world.fieldDisplays.read(field),
    stale = new FieldUnderAvatarView(read);
  stale.update(read, view(0).field(field));
  expect(Math.abs(stale.under.toGlobal({ x: 0, y: 0 }).x - view(0).avatar().x)).toBeGreaterThan(3);
  stale.destroy();
});

test('the blended player position seen through the blended field is the avatar', () => {
  const { world, step, view } = run();
  for (let i = 0; i < 15; i++) step(walk(movementFrom({ down: true, right: true })));
  for (const alpha of ALPHAS) {
    const motion = view(alpha),
      player = motion.tank(world.player)!;
    expect(player.x).toBeLessThan(world.player.x);
    near(
      fieldPoint({ x: player.x, y: player.y }, motion.field(world.currentWrapper, 'actors')),
      motion.avatar(),
    );
  }
});

test('a real field crossing never moves the camera far enough to snap, and keeps the bubble', () => {
  const { world, history, step, view } = run();
  const positions = () =>
    new Map(
      world.attachedFields().map(({ field }) => {
        const { x, y } = plainTransforms(world).field(field, 'actors');
        return [field, { x, y }];
      }),
    );
  const first = world.currentWrapper;
  let before = positions(),
    crossed = 0,
    furthest = 0,
    blended = 0;
  for (let i = 0; i < 1000 && (world.currentWrapper === first || world.transit); i++) {
    step();
    const after = positions();
    if (world.transit) {
      crossed++;
      expect(history.cameraCut).toBe(false);
      for (const [field, to] of after) {
        const from = before.get(field);
        if (!from) continue;
        const moved = Math.hypot(to.x - from.x, to.y - from.y);
        furthest = Math.max(furthest, moved);
        if (moved > 1) {
          near(view(0.5).field(field, 'actors'), lerp(from, to, 0.5));
          blended++;
        }
      }
      near(bubble(world, view(0.5)), view(0.5).avatar(), 0.2);
    }
    before = after;
  }
  expect(world.currentWrapper).not.toBe(first);
  expect(crossed).toBeGreaterThan(5);
  expect(blended).toBeGreaterThan(5);
  expect(furthest).toBeGreaterThan(50);
  expect(furthest).toBeLessThan(CAMERA_SNAP_DISTANCE);
});

test('a short teleport is shown at once, not slid', () => {
  const teleporter: TankDesign = {
    ...STARTER,
    parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'jump', type: 3011 }],
  };
  const { world, history, step, view } = run(new World([], [STARTER, teleporter], 50));
  step(emptyInput());
  step(emptyInput());
  expect(history.cameraCut).toBe(false);
  const from = world.player.x;
  step({
    ...emptyInput(),
    secondary: true,
    aim: { x: SIMULATION_BOX.cx + 60, y: SIMULATION_BOX.cy },
  });
  const moved = Math.abs(world.player.x - from);
  expect(moved).toBeGreaterThan(10);
  expect(moved).toBeLessThan(CAMERA_SNAP_DISTANCE / 2);
  expect(history.cameraCut).toBe(true);
  const field = world.currentWrapper,
    plain = plainTransforms(world);
  expect(view(0).field(field, 'actors')).toEqual(plain.field(field, 'actors'));
  expect(view(0).tank(world.player)).toBeUndefined();
  expect(view(0).cameraLag()).toEqual({ x: 0, y: 0 });
  step(emptyInput());
  expect(history.cameraCut).toBe(false);
});

function shot(world: World, more: Partial<Projectile> = {}) {
  return createProjectile(world.nextId(), {
    owner: world.player.uid,
    enemy: false,
    kind: 'shell',
    symbol: 1721,
    x: 0,
    y: 100,
    angle: 0,
    speed: 10,
    damage: 1,
    ...more,
  });
}

test('projectiles and pickups blend between steps and snap on a jump', () => {
  const { world, history, view } = run();
  const field = world.currentWrapper,
    bullet = shot(world);
  world.addBullet(bullet);
  spawnPickups(world, { x: 100, y: 0 }, 1);
  const pickup = world.pickups[0];
  recordWorld(history, world);
  bullet.x = 40;
  bullet.angle = 20;
  pickup.x += 8;
  const pickupAt = pickup.x;
  recordWorld(history, world);
  expect(view(0.25).bullet(bullet, field)).toMatchObject({ x: 10, y: 100, angles: [5] });
  expect(view(0.5).pickup(pickup, field)!.x).toBeCloseTo(pickupAt - 4);
  expect(view(1).bullet(bullet, field)).toBeUndefined();
  expect(view(1).pickup(pickup, field)).toBeUndefined();
  bullet.x += 300;
  pickup.x += 300;
  recordWorld(history, world);
  expect(view(0.5).bullet(bullet, field)).toBeUndefined();
  expect(view(0.5).pickup(pickup, field)).toBeUndefined();
});

test('a grow shot turns by its heading, the angle its art is drawn with', () => {
  const { world, history, view } = run();
  const grow = shot(world, { kind: 'grow', symbol: 1943, angle: 0 });
  const art = () => JSON.stringify(projectilePolygons(grow));
  const still = art();
  grow.angle = 5;
  expect(art()).toBe(still);
  grow.heading = 5;
  expect(art()).not.toBe(still);
  expect(drawnAngle(grow)).toBe(grow.heading);
  const shell = shot(world);
  shell.heading = 90;
  expect(drawnAngle(shell)).toBe(shell.angle);

  grow.heading = 0;
  world.addBullet(grow);
  recordWorld(history, world);
  grow.angle = -5; // The jitter of `simulation/grow.ts`.
  grow.x += 10;
  recordWorld(history, world);
  expect(view(0.5).bullet(grow, world.currentWrapper)!.angles[0]).toBe(0);
});

test('the turret tether ends on its drawn owner after the shot is moved', () => {
  const { world, history, view } = run();
  const bullet = shot(world, { x: 10, y: 20, angle: 30 });
  world.addBullet(bullet);
  recordWorld(history, world);
  bullet.x += 12;
  bullet.angle += 40;
  recordWorld(history, world);
  const moved = view(0.25).bullet(bullet, world.currentWrapper)!,
    owner = { x: 70, y: -15 },
    target = tetherTarget(bullet, moved, owner),
    turn = ((moved.angles[0] - bullet.angle) * Math.PI) / 180,
    dx = target.x - bullet.x,
    dy = target.y - bullet.y;
  // The same move the renderer applies to the shot's drawing.
  near(
    {
      x: moved.x + dx * Math.cos(turn) - dy * Math.sin(turn),
      y: moved.y + dx * Math.sin(turn) + dy * Math.cos(turn),
    },
    owner,
    1e-9,
  );
  expect(tetherTarget(bullet, undefined, owner)).toBe(owner);
});

function hudScene() {
  const world = new World([], [], 50);
  world.player.design = {
    ...STARTER,
    parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'bars', type: 5002 }],
  };
  const enemy = createTank(1000, STARTER, 'enemy', 250, 0),
    ally = createTank(1001, STARTER, 'ally', -80, 0);
  world.field.enemies = [enemy];
  importActorFixtures(world);
  world.allies = [ally];
  importActorFixtures(world);
  const scene = run(world);
  for (let i = 0; i < 10; i++) scene.step();
  return { ...scene, enemy, ally };
}

test('ally rings and health bars move with their drawn tanks', () => {
  const { world, step, view, enemy, ally } = hudScene();
  const field = world.currentWrapper,
    screen = (t: Vec) =>
      fieldPoint({ x: t.x, y: t.y }, plainTransforms(world).field(field, 'actors'));
  const zoom = 0.8;
  const before = [screen(ally), screen(enemy)];
  step();
  const after = [screen(ally), screen(enemy)],
    shifts = view(0).hudShifts(zoom);
  for (const [i, shift] of [shifts.allies.get(ally.uid), shifts.passives.get(enemy.uid)].entries())
    near(
      shift!,
      { x: (before[i].x - after[i].x) * zoom, y: (before[i].y - after[i].y) * zoom },
      0.11,
    );
  expect(view(1).hudShifts(zoom)).toEqual({ allies: new Map(), passives: new Map() });

  // The drawn readouts take the shift.
  const hud = new TacticalHudView();
  const left = () => hud.root.getLocalBounds().minX;
  const skin = hudSkin(1);
  hud.update(world.tacticalHud, undefined, undefined, skin);
  const plain = left();
  hud.update(
    world.tacticalHud,
    {
      allies: new Map(world.tacticalHud.allies.map(({ uid }) => [uid, { x: -7, y: 0 }])),
      passives: new Map(world.tacticalHud.passives.map(({ uid }) => [uid, { x: -7, y: 0 }])),
    },
    undefined,
    skin,
  );
  expect(left()).toBeCloseTo(plain - 7);
  hud.destroy();
});

test('readouts the world froze stay where they are', () => {
  const { world, step, view, enemy } = hudScene();
  world.player.status.stun = 10;
  step();
  step();
  const shifts = view(0).hudShifts(1);
  expect(world.tacticalHud.passives.some((p) => p.uid === enemy.uid)).toBe(true);
  expect(shifts.passives.size).toBe(0);
});

test('background particles hold back by their share of the camera lag', () => {
  const { world, step, view } = run();
  let moved = { x: 0, y: 0 };
  world.onCameraMove = (x, y) => {
    moved = { x: moved.x + x, y: moved.y + y };
  };
  for (let i = 0; i < 15; i++) step();
  moved = { x: 0, y: 0 };
  step();
  expect(moved.x).toBeGreaterThan(3);
  near(view(0).cameraLag(), moved);
  expect(view(1).cameraLag()).toEqual({ x: 0, y: 0 });

  // A particle held back by the whole lag is where it was before the move (but for its drift).
  const layer = new BackgroundParticles(() => 0.5);
  layer.advance();
  const particle = layer.particles[1],
    before = { x: particle.x, y: particle.y };
  layer.move(moved.x, moved.y);
  layer.advance();
  const share = particleParallax(particle.z);
  near(
    { x: particle.x + moved.x * share, y: particle.y + moved.y * share },
    { x: before.x + particle.vx, y: before.y + particle.vy },
    1e-9,
  );
});

test('alpha 1 after frames gives exactly the plain transforms and placements', () => {
  const { world, step, view, enemy, ally } = hudScene();
  step(walk({ fire: true }));
  const motion = view(1),
    plain = plainTransforms(world),
    field = world.currentWrapper;
  for (const slot of [undefined, 'background', 'underMask', 'actors', 'life'] as const)
    expect(motion.field(field, slot)).toEqual(plain.field(field, slot));
  for (const kind of ['bullet', 'top'] as const)
    expect(motion.layer(field, kind)).toEqual(plain.layer(field, kind));
  expect(motion.bottom(field)).toEqual(plain.bottom(field));
  expect(motion.tutorial(field)).toEqual(plain.tutorial(field));
  expect(motion.avatar()).toEqual(plain.avatar());
  expect(motion.avatarUnder(field)).toEqual(
    world.fieldDisplays.readPose(field, 'avatarUnder').pose.matrix,
  );
  expect(world.bullets.length).toBeGreaterThan(0);
  for (const tank of [world.player, enemy, ally])
    expect(motion.tank(tank, tank === world.player ? undefined : field)).toBeUndefined();
  for (const bullet of world.bullets) expect(motion.bullet(bullet, field)).toBeUndefined();
  expect(motion.tankShift(enemy, field, 1)).toBeUndefined();
  expect(motion.cameraLag()).toEqual({ x: 0, y: 0 });
});

test('a camera jump with no teleport flag is not blended either', () => {
  const { world, history, view } = run();
  const field = world.currentWrapper;
  world.fieldDisplays.moveCurrent(field, { x: CAMERA_SNAP_DISTANCE + 50, y: 0 });
  recordWorld(history, world);
  expect(view(0.5).field(field, 'actors')).toEqual(plainTransforms(world).field(field, 'actors'));
});

test('a world that holds still gives one picture for every alpha, also after artwork frames', () => {
  const { world, history, view } = run();
  const field = world.currentWrapper;
  world.command({ type: 'pause' });
  world.step(emptyInput());
  recordWorld(history, world);
  world.artworkFrame();
  recordWorld(history, world);
  const plain = plainTransforms(world);
  for (const alpha of ALPHAS) {
    expect(view(alpha).field(field, 'actors')).toEqual(plain.field(field, 'actors'));
    expect(view(alpha).layer(field, 'bullet')).toEqual(plain.layer(field, 'bullet'));
    expect(view(alpha).avatar()).toEqual(plain.avatar());
    const tank = view(alpha).tank(world.player);
    if (tank) expect(tank.angles[0]).toBe(world.player.rotation);
  }
});
