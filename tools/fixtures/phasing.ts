import { importActorFixtures } from './actor-attachments';
import { Application } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { STARTER } from '../../src/game/data/catalog';
import { World, emptyInput } from '../../src/game/simulation/world';
import { fixtureEnemy } from './fixture-enemy';
import { ArtTextures } from '../../src/game/render/art-textures';
import { photorealTanks } from './photoreal-tanks';

/** Real active World frames and production paint, sampled with an opaque reference pose. */
export async function showPhasing(pack: AssetPack, host: HTMLElement) {
  const app = new Application(),
    textures = new ArtTextures(),
    world = new World([], [], 31);
  world.rng.next = () => 0.5;
  world.hitTest = () => false;
  const tank = fixtureEnemy(
    world.nextId(),
    {
      ...STARTER,
      id: 'E-phasing-fixture',
      avatar: false,
      speed: 0,
      life: 100,
      parts: [STARTER.parts[0], { ...STARTER.parts[1], type: 6004 }],
    },
    0,
    0,
    undefined,
    undefined,
    world,
  );
  world.field.enemies = [tank];
  importActorFixtures(world);
  world.field.cleared = false;
  tank.guns[0].phasing!.counter = 0;
  // Retain one art pose: changing body geometry must not masquerade as an alpha change.
  const painted = { ...tank };
  await app.init({
    width: 110,
    height: 110,
    background: '#0b3c5a',
    autoStart: false,
    preference: 'webgl',
    preserveDrawingBuffer: true,
  });
  host.appendChild(app.canvas);
  const rig = await photorealTanks(app, pack, textures),
    view = rig.view(tank.design, world.poses);
  view.container.position.set(55, 55);
  await rig.ready(tank.design);
  const gallery = document.createElement('canvas');
  gallery.width = 550;
  gallery.height = 450;
  const ctx = gallery.getContext('2d')!;
  ctx.fillStyle = '#0b3c5a';
  ctx.fillRect(0, 0, 550, 450);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 110;
  const read = cv.getContext('2d', { willReadFrequently: true })!;
  const pixels = () => {
    read.drawImage(app.canvas, 0, 0, 110, 110);
    return read.getImageData(0, 0, 110, 110).data;
  };
  // The ground is opaque, so the ink is how far the picture is from the one without the tank.
  rig.drawBare();
  const bare = pixels();
  const distance = () => {
    let ink = 0;
    const shown = pixels();
    for (let i = 0; i < shown.length; i++) ink += Math.abs(shown[i]! - bare[i]!);
    return ink;
  };
  const samples: {
    frame: number;
    counter: number;
    alpha: number;
    ink: number;
    again: number;
  }[] = [];
  let frame = 0;
  for (const target of [0, 20, 50, 150, 200, 300]) {
    while (frame < target) {
      world.step(emptyInput());
      frame++;
    }
    painted.alpha = tank.alpha;
    const draw = () => {
      rig.forget(painted);
      rig.drawBare([view, painted]);
      return distance();
    };
    const ink = draw(),
      cell = samples.length,
      x = (cell % 3) * 180,
      y = Math.floor(cell / 3) * 210;
    ctx.drawImage(app.canvas, x + 30, y + 50, 110, 110);
    ctx.fillStyle = '#ffffff';
    ctx.font = '12px Arial';
    ctx.fillText(`Run ${frame}: ${tank.alpha}`, x + 6, y + 20);
    samples.push({
      frame,
      counter: tank.guns[0].phasing!.counter,
      alpha: tank.alpha,
      ink,
      again: draw(),
    });
  }
  // The scene without the tank, once more: no distance.
  view.container.visible = false;
  rig.drawBare();
  const control = distance();
  const before = { counter: tank.guns[0].phasing!.counter, alpha: tank.alpha };
  world.pause();
  for (let i = 0; i < 20; i++) world.step(emptyInput());
  const paused = { counter: tank.guns[0].phasing!.counter, alpha: tank.alpha };
  view.destroy();
  rig.destroy();
  textures.destroy();
  app.destroy(true, { children: true });
  host.appendChild(gallery);
  return { samples, control, before, paused };
}
