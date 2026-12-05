import { expect, test } from 'bun:test';
import type { AssetPack } from '../src/game/assets/asset-pack';
import { GameRenderer } from '../src/game/render/pixi-renderer';
import { World, emptyInput } from '../src/game/simulation/world';
import { movementFrom } from '../src/game/core/movement';

/** A renderer that has seen a player on the move, so that a blend differs from the latest step. */
function moving(holdBehindScreens: boolean) {
  const world = new World([], [], 4),
    renderer = new GameRenderer({} as AssetPack, true);
  renderer.holdBehindScreens = holdBehindScreens;
  renderer.frame(world);
  for (let i = 0; i < 15; i++) {
    world.step({ ...emptyInput(), ...movementFrom({ right: true }) });
    renderer.frame(world);
  }
  return { world, renderer };
}

test('a pause between two steps holds the latest step, not the blend', () => {
  const { world, renderer } = moving(true),
    field = world.currentWrapper,
    latest = renderer.motion(world, 1).field(field);
  expect(renderer.motion(world, 0.5).field(field).x).not.toBe(latest.x);
  expect(renderer.motion(world, 0.5).tank(world.player)).toBeDefined();
  expect(renderer.cameraLag(world, 0.5).x).not.toBe(0);

  world.command({ type: 'pause' });
  expect(world.mode).toBe('paused');
  const held = renderer.motion(world, 0.5);
  expect(held.field(field)).toEqual(latest);
  expect(held.avatar()).toEqual(renderer.motion(world, 1).avatar());
  expect(held.tank(world.player)).toBeUndefined();
  expect(renderer.cameraLag(world, 0.5)).toEqual({ x: 0, y: 0 });
});

test('an upgrade or edit menu between two steps holds the latest step too', () => {
  const { world, renderer } = moving(true),
    field = world.currentWrapper,
    latest = renderer.motion(world, 1).field(field);
  renderer.menuOpen = () => true;
  expect(renderer.motion(world, 0.5).field(field)).toEqual(latest);
  expect(renderer.motion(world, 0.5).tank(world.player)).toBeUndefined();
  expect(renderer.cameraLag(world, 0.5)).toEqual({ x: 0, y: 0 });
  renderer.menuOpen = () => false;
  expect(renderer.motion(world, 0.5).tank(world.player)).toBeDefined();
});

test('a renderer that does not hold keeps blending a paused world', () => {
  const { world, renderer } = moving(false);
  world.command({ type: 'pause' });
  expect(renderer.motion(world, 0.5).tank(world.player)).toBeDefined();
  expect(renderer.cameraLag(world, 0.5).x).not.toBe(0);
});
