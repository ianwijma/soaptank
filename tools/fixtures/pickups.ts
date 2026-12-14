import { Rectangle } from 'pixi.js';
import { importAvatarFixture } from './avatar-attachments';
import { captureCanvas } from './pixi-capture';
import { importPickupFixtures } from './pickup-attachments';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { hitTest } from '../../src/game/core/art/tank-shapes';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { STARTER } from '../../src/game/data/catalog';
import { GameRenderer } from '../../src/game/render/pixi-renderer';
import { createTank } from '../../src/game/simulation/tank';
import { World, emptyInput } from '../../src/game/simulation/world';

/** Alpha contact and the rendered bubble disappear in the same collection phase. */
export async function showPickupProof(pack: AssetPack, host: HTMLElement) {
  const world = new World([], [], 1),
    renderer = new GameRenderer(pack);
  world.player = createTank(
    world.player.uid,
    { ...STARTER, parts: [{ ...STARTER.parts[0], type: 1003, radius: 22.5, scale: 1 }] },
    'player',
    0,
    0,
    50,
    1,
  );
  importAvatarFixture(world);
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  let edge = 0;
  for (let x = 0; x < 100; x += 0.5) if (hitTest(world.poses, world.player, x, 0)) edge = x;
  const pickup = {
    uid: world.nextId(),
    x: edge + 8,
    y: 0,
    value: 5,
    vx: 0,
    vy: 0,
    rotation: 35,
    scattering: false,
    collected: false,
    forced: true,
    dead: false,
  };
  world.pickups.push(pickup);
  importPickupFixtures(world);
  const canvas = document.createElement('canvas');
  canvas.width = 550;
  canvas.height = 450;
  const ctx = canvas.getContext('2d')!;
  await renderer.init(host, DEFAULT_SETTINGS);
  const snapshots = [],
    start = pickup.x;
  try {
    for (let index = 0; index < 3; index++) {
      if (index) world.step(emptyInput());
      renderer.draw(world, DEFAULT_SETTINGS);
      ctx.drawImage(renderer.app.canvas, 0, index * 150, 550 / 3, 150);
      if ((DEFAULT_SETTINGS.look as string) === 'new') {
        // The fixed source rectangle below only holds water at this stage size, so in the new look
        // the magnified crop is taken round the pickup's first position, real scene and light.
        const from = renderer.pickupArt.toGlobal({ x: start - 50, y: -21.5 }),
          to = renderer.pickupArt.toGlobal({ x: start + 50, y: 21.5 });
        const picture = captureCanvas(renderer.app.renderer, {
          target: renderer.app.stage,
          frame: new Rectangle(from.x, from.y, to.x - from.x, to.y - from.y),
          resolution: 4,
        }) as HTMLCanvasElement;
        ctx.drawImage(picture, 200, index * 150, 350, 150);
      } else {
        // Magnified crop makes the contact progression easy to inspect alongside each scene.
        ctx.drawImage(
          renderer.app.canvas,
          210 * 2,
          187.5 * 2,
          175 * 2,
          75 * 2,
          200,
          index * 150,
          350,
          150,
        );
      }
      snapshots.push({
        life: world.player.life,
        count: world.pickups.length,
        x: pickup.x,
        contact: hitTest(world.poses, world.player, pickup.x, pickup.y),
      });
    }
    return { edge, snapshots };
  } finally {
    renderer.destroy();
    host.replaceChildren(canvas);
  }
}
