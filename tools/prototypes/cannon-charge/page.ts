// PROTOTYPE (decision 298): a page that charges one Massive Cannon in the real game renderer, step
// by step, for the pictures of `render.ts`. Not part of the game build.
import '../../fixtures/apply-look';
import { AssetPack } from '../../../src/game/assets/asset-pack';
import { triggerMassiveCharge } from '../../../src/game/core/mounted-art';
import { DEFAULT_SETTINGS } from '../../../src/game/core/constants';
import { ENEMIES, STARTER } from '../../../src/game/data/catalog';
import type { ChargeOption } from '../../../src/game/render/photoreal/cannon-charge';
import { pinRenderTime } from '../../../src/game/render/render-clock';
import { createTank } from '../../../src/game/simulation/tank';
import { World, emptyInput } from '../../../src/game/simulation/world';
import type { TankDesign } from '../../../src/game/core/types';
import type { Container } from 'pixi.js';
import { importActorFixtures } from '../../fixtures/actor-attachments';
import { importAvatarFixture } from '../../fixtures/avatar-attachments';
import { fixtureRenderer } from '../../fixtures/fixture-renderer';

const SETTINGS = { ...DEFAULT_SETTINGS, shake: false };

/** A whole tank: the bubble body of a built-in enemy with one Massive Cannon at its front. */
function design(): TankDesign {
  const body = ENEMIES[42]!;
  return {
    ...body,
    parts: [
      ...body.parts,
      { ...STARTER.parts[1]!, key: 'massive', type: 3008, x: 30, y: 0, scale: 1, rotation: 0 },
    ],
  };
}

let pack: AssetPack | undefined;
let renderer: Awaited<ReturnType<typeof fixtureRenderer>> | undefined;

async function setup(option: ChargeOption, side: 'player' | 'enemy') {
  renderer?.destroy();
  document.querySelector('#stage')!.replaceChildren();
  window.__soaptankCharge = option;
  pinRenderTime(1000);
  pack ??= await AssetPack.build();
  renderer = await fixtureRenderer(pack, document.querySelector('#stage')!, SETTINGS);
  const world = new World([], [], 23);
  world.field.enemies = [];
  let player = createTank(world.nextId(), design(), 'player');
  world.player = player;
  importAvatarFixture(world);
  let tank = player;
  if (side === 'enemy') {
    tank = createTank(world.nextId(), design(), 'enemy');
    // Far to the side, and the player with no gun, so that it is not in the enemy's picture.
    world.player = player = createTank(
      world.nextId(),
      { ...STARTER, parts: [STARTER.parts[0]!] },
      'player',
    );
    importAvatarFixture(world);
    tank.x = player.x + 180;
    tank.y = player.y;
    tank.rotation = Math.PI;
    world.field.enemies.push(tank);
    importActorFixtures(world);
  }
  const home = { x: tank.x, y: tank.y, rotation: tank.rotation };
  const gun = tank.guns.find((candidate) => candidate.part.type === 3008)!;
  const hold = () => {
    Object.assign(tank, home);
    tank.velocity.x = tank.velocity.y = 0;
    // The enemy's own trigger stays quiet (its counter counts up to the rate, the player's down):
    // the charge is started by `advance` alone.
    for (const mounted of tank.guns) mounted.counter = side === 'enemy' ? 0 : 10000;
  };
  let step = 0;
  let flash = true;
  const draw = () => {
    pinRenderTime(1000 + step * 20);
    // The first field's instructions are on the ground: not part of what is being chosen.
    const { captions } = renderer as unknown as { captions?: { root: Container } };
    if (captions) captions.root.alpha = 0;
    if (!flash) world.mainEffects.flashes.length = 0;
    renderer!.draw(world, SETTINGS);
  };
  await renderer.settle(world, SETTINGS);
  // A few quiet steps, so that the gun models and the tank's art are up.
  for (let i = 0; i < 6; i++) {
    hold();
    world.step(emptyInput());
    hold();
    draw();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  step = -1000;
  let charging = false;
  return {
    /** Advances to `target` steps after the trigger (negative: at rest) and draws. */
    advance(target: number, withFlash: boolean) {
      flash = withFlash;
      if (step < -999) step = Math.min(target, 0) - 1;
      while (step < target) {
        step++;
        if (step === 0 && !charging) {
          charging = true;
          triggerMassiveCharge(gun, tank.artAge);
          world.scheduleShot(tank, gun, 26);
        } else {
          hold();
          world.step(emptyInput());
          hold();
        }
        draw();
      }
      const nodes = (renderer as unknown as { tankNodes: Map<unknown, { container: Container }> })
        .tankNodes;
      const container = nodes.get(tank)!.container;
      const centre = container.toGlobal({ x: 0, y: 0 });
      return {
        x: centre.x,
        y: centre.y,
        shots: world.bullets.length,
        elapsed: gun.mountedPlay ? tank.artAge + 1 - gun.mountedPlay.age : null,
        partX: gun.part.x,
        partY: gun.part.y,
      };
    },
  };
}

let run: Awaited<ReturnType<typeof setup>>;
Object.assign(window, {
  setup: async (option: ChargeOption, side: 'player' | 'enemy') => {
    run = await setup(option, side);
  },
  advance: (step: number, flash: boolean) => run.advance(step, flash),
});
