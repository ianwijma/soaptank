import { importAvatarFixture } from '../tools/fixtures/avatar-attachments';
import { expect, test } from 'bun:test';
import { HudState, HUD, fireLayout, secondaryRate, weaponRows } from '../src/game/core/hud';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import { playerHealth } from '../src/game/simulation/play-stats';
import { World, emptyInput } from '../src/game/simulation/world';
import { applyProjectileStatus } from '../src/game/simulation/status';
import { createTank } from '../src/game/simulation/tank';

function player(...ids: number[]) {
  return createTank(
    123,
    {
      ...STARTER,
      parts: ids.map((type, i) => ({
        ...STARTER.parts[1],
        key: String(i),
        type,
      })),
    },
    'player',
    0,
    0,
    50,
    2,
  );
}
/** The four numbers the panel shows: health of its maximum, growth of its length. */
const bars = (life: number, growth = 0, maxLife = 50, growthLength = 50) => ({
  life,
  maxLife,
  growth,
  growthLength,
});
test('HUD motion uses frame easing and detects health changes after motion', () => {
  const hud = new HudState();
  hud.advance(bars(1), 54);
  expect(hud.lifeY).toBeCloseTo(496.04, 8);
  expect(hud.lifeIdle).toBe(0);
  hud.advance(bars(1), 54);
  expect(hud.lifeY).toBeCloseTo(476.072, 8);
  for (let i = 0; i < 74; i++) hud.advance(bars(1), 54);
  expect(hud.lifeIdle).toBe(75);
  const visibleY = hud.lifeY;
  hud.advance(bars(2), 54);
  expect(hud.lifeY).toBeGreaterThan(visibleY);
  expect(hud.lifeIdle).toBe(0);
  const retreatY = hud.lifeY;
  hud.advance(bars(2), 54);
  expect(hud.lifeY).toBeLessThan(retreatY);
});
test('a growth change alone also slides the health and growth panel in', () => {
  const hud = new HudState();
  for (let i = 0; i < 80; i++) hud.advance(bars(5), 54);
  expect(hud.lifeIdle).toBe(75);
  hud.advance(bars(5, 3), 54);
  expect(hud.lifeIdle).toBe(0);
});
test('a change of only the maximum health, or only the growth length, slides the panel in', () => {
  // 50 of 50 edited into a build of 180: the same health number, a new maximum.
  const hud = new HudState();
  for (let i = 0; i < 80; i++) hud.advance(bars(50), 54);
  expect(hud.lifeIdle).toBe(75);
  hud.advance(bars(50, 0, 180), 54);
  expect(hud.lifeIdle).toBe(0);
  for (let i = 0; i < 80; i++) hud.advance(bars(50, 0, 180), 54);
  expect(hud.lifeIdle).toBe(75);
  hud.advance(bars(50, 0, 180, 100), 54);
  expect(hud.lifeIdle).toBe(0);
});
test('an edit that only changes the maximum health brings the retracted panel back', () => {
  const world = new World([], [], 1);
  const big = AVATARS.find((avatar) => avatar.name === 'Destroyer')!;
  expect(playerHealth(big)).toBeGreaterThan(50);
  // The level is set first, to one whose class limit allows the Destroyer (class 6); the panel
  // then retracts, so only the edit can bring it back.
  world.progression.level = 5;
  for (let i = 0; i < 80; i++) world.step(emptyInput());
  expect(world.hud.lifeIdle).toBe(75);
  world.command({ type: 'edit-player', design: big });
  expect(world.player.life).toBe(50);
  expect(world.player.maxLife).toBe(playerHealth(big));
  world.closeSecondaryHelp(); // The first secondary weapon opens its help; the frames wait for it.
  world.step(emptyInput());
  world.step(emptyInput());
  expect(world.hud.lifeIdle).toBeLessThan(75);
});
test('fire panel retreats by its full authored height after 75 idle frames', () => {
  const hud = new HudState();
  hud.revealFire();
  for (let i = 0; i < 75; i++) hud.advance(bars(1), 54);
  expect(hud.fireIdle).toBe(75);
  expect(hud.fireY).toBeCloseTo(HUD.fire.y, 4);
  for (let i = 0; i < 100; i++) hud.advance(bars(1), 54);
  expect(hud.fireY).toBeCloseTo(-141.5, 6);
  expect(fireLayout(9).height).toBe(177);
});
test('weapon rows retain first mount order, first counter and whole names', () => {
  const tank = player(2002, 2001, 2002, 3010, 5006);
  tank.guns[0].counter = 10;
  tank.guns[2].counter = 0;
  const rows = weaponRows(tank);
  expect(rows.map((r) => [r.gun.part.type, r.count, r.label])).toEqual([
    [2002, 2, '2× Heavy Cannons'],
    [2001, 1, 'Basic Cannon'],
  ]);
  expect(rows[0].gun).toBe(tank.guns[0]);
  tank.guns[1].counter = 6;
  expect(weaponRows(tank)[1].fill).toBeCloseTo(7 / 13, 8);
  tank.guns[1].counter = -1;
  expect(weaponRows(tank)[1].fill).toBe(1);
  expect(secondaryRate(tank)).toBeGreaterThan(0);
});
test('holding primary reveals HUD between shots, including when jammed', () => {
  const world = new World([], [], 1);
  applyProjectileStatus(world, world.player, 'jam', 200);
  const input = { ...emptyInput(), fire: true };
  for (let i = 0; i < 100; i++) world.step(input);
  expect(world.stats.shots).toBe(0);
  expect(world.hud.fireIdle).toBe(1);
  expect(world.hud.fireY).toBeCloseTo(HUD.fire.y, 6);
});
test('secondary cooldown input and automatic weapons do not keep the fire HUD awake', () => {
  const world = new World([], [], 1);
  world.player = player(3010);
  importAvatarFixture(world);
  world.player.life = 2;
  world.secondaryCounter = 200;
  world.step({ ...emptyInput(), secondary: true });
  expect(world.hud.fireIdle).toBe(75);
  world.secondaryCounter = 0;
  world.step({ ...emptyInput(), secondary: true });
  expect(world.hud.fireIdle).toBe(1);
  world.player = player(5006);
  importAvatarFixture(world);
  world.player.life = 2;
  for (let i = 0; i < 80; i++) world.step(emptyInput());
  expect(world.stats.shots).toBeGreaterThan(0);
  expect(world.hud.fireIdle).toBe(75);
});
test('HUD clocks advance during crossings and freeze during pause or Apocalypse control suspension', () => {
  const world = new World([], [], 1);
  world.step({ ...emptyInput(), fire: true });
  world.jump({ x: 1, y: 0 });
  const y = world.hud.fireY;
  world.step(emptyInput());
  expect(world.hud.fireY).not.toBe(y);
  expect(world.hud.fireIdle).toBe(2);
  world.pause();
  const paused = world.hud.fireY;
  world.step({ ...emptyInput(), fire: true });
  expect(world.hud.fireY).toBe(paused);
  world.resume();
  world.beginCollapse(0);
  world.step(emptyInput());
  expect(world.hud.fireIdle).toBe(2);
  expect(world.hud.fireY).toBe(paused);
});
