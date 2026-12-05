import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS, SIMULATION_BOX } from '../src/game/core/constants';
import { STARTER } from '../src/game/data/catalog';
import emitters from '../src/game/data/emitters.json';
import { collapseShakeCorrection, drawnShake } from '../src/game/render/drawn-shake';
import { projectEffects } from '../src/game/render/effect-projection';
import { StageRuntime } from '../src/game/services/stage-runtime';
import { createTank } from '../src/game/simulation/tank';
import { tickGuns } from '../src/game/simulation/weapons';
import { World, emptyInput } from '../src/game/simulation/world';
import { importActorFixtures } from './fixtures/actor-attachments';
import { importAvatarFixture } from '../tools/fixtures/avatar-attachments';
import { setFieldFixtureLayout } from './fixtures/field-layout';

interface Variant {
  shake?: boolean;
  zoom?: number;
  hosted?: boolean;
}

/** Massive Cannon shots shake the screen while the run plays in a field of enemies. */
function play({ shake = true, zoom = 1, hosted = false }: Variant) {
  const stage = hosted ? new StageRuntime() : undefined,
    world = new World([], [], 17, stage?.effects);
  world.player = createTank(
    world.nextId(),
    { ...STARTER, parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 3008 }] },
    'player',
    0,
    0,
    1500,
  );
  // The top level with spare health: no upgrade menu or downgrade interrupts the run.
  world.progression.level = 6;
  importAvatarFixture(world);
  world.viewZoom = zoom;
  world.jump({ x: 1, y: 0 });
  const input = { ...emptyInput(), secondary: true, fire: true, aim: { x: 400, y: 225 } };
  const settings = { ...DEFAULT_SETTINGS, shake, zoom };
  let step = () => world.step(input);
  if (stage) {
    // The browser's wiring: the stage owns the clock and the viewport says what is drawn.
    stage.shakeOffset = () => drawnShake(world, settings);
    stage.subscribe({ mainStep: () => world.step(input) });
    step = () => stage.advance(20);
  }
  let shaken = 0,
    drawn = 0;
  const trace = [];
  for (let i = 0; i < 300; i++) {
    step();
    const offset = world.shake.position;
    if (offset.x || offset.y) shaken++;
    const picture = stage?.shakeOffset();
    if (picture && (picture.x || picture.y)) drawn++;
    trace.push({
      rng: world.rng.state,
      shake: { ...offset },
      player: [world.player.x, world.player.y, world.player.life],
      enemies: (world.transit?.next ?? world.field).enemies.map((enemy) => [
        enemy.design.name,
        enemy.x,
        enemy.y,
        enemy.life,
      ]),
    });
  }
  return { trace, shaken, drawn };
}

test('the shake setting, the zoom and the stage host leave a run unchanged', () => {
  const headless = play({});
  expect(headless.shaken).toBeGreaterThan(0);
  expect(headless.trace.some((frame) => frame.enemies.length > 0)).toBe(true);
  const variants: Variant[] = [
    { shake: false },
    { zoom: 0.5 },
    { zoom: 1.5 },
    { hosted: true },
    { hosted: true, zoom: 0.5, shake: false },
    { hosted: true, zoom: 1.5 },
  ];
  for (const variant of variants) {
    const run = play(variant);
    expect(run.trace).toEqual(headless.trace);
    // The setting only decides what is drawn.
    if (variant.hosted) expect(run.drawn).toBe(variant.shake === false ? 0 : headless.shaken);
  }
}, 30_000);

/** One Spike run with an emitter placed on the edge of the stage-corner range check. */
function spike(offset: { x: number; y: number }, zoom: number) {
  const world = new World([], [], 3),
    owner = createTank(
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
    ),
    gun = owner.guns[0];
  world.field.enemies = [owner];
  importActorFixtures(world);
  world.player.life = 40;
  world.player.radius = 0.1;
  world.viewZoom = zoom;
  // The stage centre is 355.3 px from the stage's corner; this emitter is 339.3 px from it.
  const last = emitters['4026'].length - 1,
    emitter = world.muzzle(owner, gun, 13, last);
  Object.assign(world.player, { x: emitter.x + 275, y: emitter.y - 114.3 });
  setFieldFixtureLayout(world);
  world.shake.position = offset;
  const points: number[][] = [];
  world.hitTest = (_, x, y) => {
    points.push([x - world.player.x, y - world.player.y]);
    return true;
  };
  world.actorParents.sync(world);
  tickGuns(world, owner, emptyInput());
  return { life: world.player.life, velocity: { ...world.player.velocity }, points };
}

test('the shake offset still decides a Spike hit, and the zoom does not', () => {
  const still = spike({ x: 0, y: 0 }, 1),
    shaken = spike({ x: -3.5, y: 0 }, 1);
  expect(still).toMatchObject({ life: 40, points: [] });
  expect(shaken.life).toBe(37);
  expect(shaken.points).toHaveLength(1);
  for (const zoom of [0.5, 1.5]) {
    expect(spike({ x: 0, y: 0 }, zoom)).toEqual(still);
    expect(spike({ x: -3.5, y: 0 }, zoom)).toEqual(shaken);
  }
});

/**
 * A Spike run through the World's own hit test (no stub). The player's parts are scaled up
 * (the shape comes from the part's art, not its stored radius) so that the emitter, `along` pixels from the avatar toward the stage corner, is inside the body.
 * The range gate is then the only thing that can still say no.
 */
function realSpike(offset: { x: number; y: number }, zoom: number, along: number) {
  const world = new World([], [], 3),
    owner = createTank(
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
  // A copy: the catalog's parts are shared with every other test.
  world.player.design = {
    ...world.player.design,
    parts: world.player.design.parts.map((part) => ({ ...part, scale: 2 })),
  };
  world.viewZoom = zoom;
  const emitter = world.muzzle(owner, owner.guns[0], 13, emitters['4026'].length - 1),
    corner = Math.hypot(SIMULATION_BOX.cx, SIMULATION_BOX.cy);
  Object.assign(world.player, {
    x: emitter.x + (along * SIMULATION_BOX.cx) / corner,
    y: emitter.y + (along * SIMULATION_BOX.cy) / corner,
  });
  setFieldFixtureLayout(world);
  world.shake.position = offset;
  world.actorParents.sync(world);
  tickGuns(world, owner, emptyInput());
  return { life: world.player.life, velocity: { ...world.player.velocity } };
}

test('with real collision geometry the shake offset decides a Spike hit and the zoom does not', () => {
  // Without a shake the range gate stops this emitter (last hit at 33.10 px); this offset
  // moves the stage far enough for it to pass (last hit at 33.49 px).
  const along = 33.3,
    still = realSpike({ x: 0, y: 0 }, 1, along),
    shaken = realSpike({ x: 4, y: -4 }, 1, along);
  expect(still.life).toBe(40);
  expect(shaken.life).toBe(37);
  expect(shaken.velocity).not.toEqual(still.velocity);
  for (const zoom of [0.5, 1.5]) {
    expect(realSpike({ x: 0, y: 0 }, zoom, along)).toEqual(still);
    expect(realSpike({ x: 4, y: -4 }, zoom, along)).toEqual(shaken);
  }
});

/** A step in which the rocket volley fires and the shake draws, with the draws labelled. */
function drawOrder() {
  const world = new World([], [], 5),
    draws: string[] = [],
    next = world.rng.next.bind(world.rng),
    tick = world.shake.tick.bind(world.shake);
  let source = 'rules';
  world.rng.next = () => {
    draws.push(source);
    return next();
  };
  world.shake.tick = (random) => {
    source = 'shake';
    tick(random);
    source = 'rules';
  };
  world.startRocketTimer(world.player, world.player.guns[0]);
  const input = emptyInput();
  world.step(input);
  world.step(input);
  // Three ticks later (the fifth step) the shake rolls and the first rocket is due.
  world.shake.shake(20);
  draws.length = 0;
  for (let i = 0; i < 3; i++) world.step(input);
  return draws;
}

test('the shake advances before the step timers draw from the rules generator', () => {
  const draws = drawOrder();
  expect(draws.filter((source) => source === 'rules').length).toBeGreaterThan(0);
  expect(draws[0]).toBe('shake');
  expect(draws.indexOf('shake')).toBeLessThan(draws.indexOf('rules'));
});

// Maintainer decision of 2026-12-02: a paused picture shows the frozen offset, not a centred one.
test('the picture shows the held offset while the world is stopped, and the shake resumes there', () => {
  const world = new World([], [], 7),
    on = { ...DEFAULT_SETTINGS, shake: true },
    off = { ...DEFAULT_SETTINGS, shake: false },
    input = emptyInput();
  world.shake.shake(40);
  for (let i = 0; i < 6; i++) world.step(input);
  const held = { ...world.shake.position },
    remaining = world.shake.remaining;
  expect(held.x || held.y).toBeTruthy();
  expect(drawnShake(world, on)).toEqual(held);
  expect(drawnShake(world, off)).toEqual({ x: 0, y: 0 });
  world.pause();
  expect(drawnShake(world, on)).toEqual(held);
  expect(drawnShake(world, off)).toEqual({ x: 0, y: 0 });
  for (let i = 0; i < 10; i++) world.step(input);
  expect(drawnShake(world, on)).toEqual(held);
  expect(world.shake.position).toEqual(held);
  expect(world.shake.remaining).toBe(remaining);
  world.resume();
  expect(drawnShake(world, on)).toEqual(held);
});

test('a collapse ring is drawn with its starting shake offset only when the setting is on', () => {
  const world = new World([], [], 9),
    on = { ...DEFAULT_SETTINGS, shake: true },
    off = { ...DEFAULT_SETTINGS, shake: false };
  world.player.x = 100;
  world.player.y = -50;
  setFieldFixtureLayout(world);
  world.shake.position = { x: 3, y: -2 };
  world.beginCollapse(0);
  const effect = world.collapse!.effect,
    paint = (settings: typeof on) =>
      projectEffects(world, collapseShakeCorrection(world, settings)).find(
        (p) => p.clip === effect,
      )!;
  // The rules bake the offset into the ring's position and keep a copy beside it.
  expect([effect.x, effect.y]).toEqual([-97, 48]);
  expect(world.collapse!.shakeAtStart).toEqual({ x: 3, y: -2 });
  expect([paint(off).x, paint(off).y]).toEqual([-100, 50]);
  expect([paint(on).x, paint(on).y]).toEqual([-97, 48]);
  // The drawing does not touch the rules' ring.
  expect([effect.x, effect.y]).toEqual([-97, 48]);
  // A stopped world keeps the ring's starting offset when shake is drawn, and drops it when not.
  world.mode = 'upgrade';
  expect([paint(on).x, paint(on).y]).toEqual([-97, 48]);
  expect([paint(off).x, paint(off).y]).toEqual([-100, 50]);
});
