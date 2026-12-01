import { expect, test } from 'bun:test';
import { StageRuntime } from '../src/game/services/stage-runtime';
import { World, emptyInput } from '../src/game/simulation/world';
import { createProjectile } from '../src/game/simulation/create-projectile';
import { tickBullet } from '../src/game/simulation/projectiles';

type Background = 'none' | 'drawn' | 'efficient' | 'stopped';

/** One run: the level-zero death escapes into a field of enemies, which then plays on. */
function play(background: Background) {
  const stage = new StageRuntime(),
    world = new World([], [], 17, stage.effects);
  const input = { ...emptyInput(), right: true, fire: true, aim: { x: 100, y: 0 } };
  let step = () => world.step(input);
  if (background !== 'none') {
    // The browser's wiring: the stage owns the clock and shake draws from the rules.
    stage.random = () => world.rng.next();
    world.onCameraMove = (x, y) => stage.background.move(x, y);
    if (background === 'efficient') stage.background.efficient = true;
    if (background === 'stopped') stage.background.stop();
    stage.subscribe({ mainStep: () => world.step(input, 20, false) });
    step = () => stage.advance(20, 50);
  }
  world.damage(world.player, 2);
  const trace = [];
  for (let i = 0; i < 400; i++) {
    step();
    trace.push({
      rng: world.rng.state,
      enemies: (world.transit?.next ?? world.field).enemies.map((enemy) => [
        enemy.design.name,
        enemy.x,
        enemy.y,
      ]),
    });
  }
  return { trace, revision: stage.background.revision };
}

test('the stage background never changes what the rules draw', () => {
  const bare = play('none');
  expect(bare.trace.some((frame) => frame.enemies.length > 0)).toBe(true);
  for (const background of ['drawn', 'efficient', 'stopped'] as const) {
    const hosted = play(background);
    // The variants really differ in what the background did.
    expect(hosted.revision > 0).toBe(background === 'drawn');
    expect(hosted.trace).toEqual(bare.trace);
  }
});

test('the collapse flash timer never draws from the rules', () => {
  const world = new World([], [], 17);
  const bullet = createProjectile(world.nextId(), {
    owner: world.player.uid,
    enemy: false,
    kind: 'apocalypse',
    symbol: 2058,
    x: 400,
    y: 200,
    angle: 90,
    speed: 6,
    damage: 0,
  });
  bullet.detonating = 53;
  tickBullet(world, bullet, emptyInput());
  const collapse = world.collapse!;
  expect(collapse.flashTimer).toBe(0);
  // Shake off, as the setting allows: only the flash roll is left to draw.
  world.mainEffects.setEnabled(false);
  world.visualRng.int = () => 25;
  const before = world.rng.state;
  (world as unknown as { tickCollapse(): void }).tickCollapse();
  expect(collapse.flashTimer).toBe(25);
  expect(world.rng.state).toBe(before);
});

test('effect rotation is seeded but never draws from the rules', () => {
  const rotations = () => {
    const world = new World([], [], 17),
      before = world.rng.state;
    const angles = [1, 2, 3].map(
      () => world.addCombatEffect({ x: 0, y: 0 }, 'impact', {}, true).rotation,
    );
    expect(world.rng.state).toBe(before);
    return angles;
  };
  const first = rotations();
  expect(new Set(first).size).toBeGreaterThan(1);
  expect(rotations()).toEqual(first);
});
