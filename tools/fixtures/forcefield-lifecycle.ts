import { importAvatarFixture } from './avatar-attachments';
import { setFieldFixtureLayout } from './field-layout';
import { Application, Rectangle } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { STARTER } from '../../src/game/data/catalog';
import { ArtTextures } from '../../src/game/render/art-textures';
import { createTank } from '../../src/game/simulation/tank';
import { createProjectile } from '../../src/game/simulation/create-projectile';
import { World, emptyInput } from '../../src/game/simulation/world';
import { photorealTanks } from './photoreal-tanks';
import { bytesOf, changedPixels } from './picture-pixels';
import { captureCanvas } from './pixi-capture';

/** Production protection view across real cleanup, pause, arrival and passive Setup. */
export async function showForcefieldLifecycle(pack: AssetPack, host: HTMLElement) {
  const app = new Application(),
    textures = new ArtTextures(),
    world = new World([], [], 83);
  await app.init({
    width: 250,
    height: 120,
    resolution: 2,
    backgroundAlpha: 0,
    autoStart: false,
    preference: 'webgl',
    preserveDrawingBuffer: true,
  });
  host.appendChild(app.canvas);
  world.player = createTank(
    world.nextId(),
    {
      ...STARTER,
      parts: [1003, 1501, 3008, 5005].map((type, i) => ({
        ...STARTER.parts[0],
        key: `field-part-${i}`,
        type,
        x: i ? 20 : -12,
        y: 0,
        scale: 1,
        rotation: 0,
      })),
    },
    'player',
    0,
    0,
    50,
    20,
  );
  importAvatarFixture(world);
  const tank = world.player;
  world.field.enemies = [];
  world.hitTest = () => false;
  const rig = await photorealTanks(app, pack, textures),
    tankView = rig.view(tank.design, world.poses);
  tankView.container.position.set(125, 60);
  await rig.ready(tank.design);
  const canvas = document.createElement('canvas');
  canvas.width = 550;
  canvas.height = 450;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b3c5a';
  ctx.fillRect(0, 0, 550, 450);
  const panels: {
    label: string;
    ink: number;
    control: number;
    domes: number;
    generation: number;
    attached: boolean;
  }[] = [];
  const stage = () =>
    captureCanvas(app.renderer, {
      target: app.stage,
      frame: new Rectangle(0, 0, 250, 120),
      resolution: 2,
    }) as HTMLCanvasElement;
  const capture = (label: string) => {
    const draw = () => {
      rig.forget(tank);
      return rig.draw([tankView, tank]).domes.length;
    };
    const domes = draw(),
      frame = stage(),
      shown = bytesOf(frame);
    draw();
    const again = bytesOf(stage());
    // What protection paints: the picture against the same one with the dome layer and the view's
    // own forcefield child (which a detached forcefield does not have) left out.
    const flat = tankView.container.children.find((child) => child.label === 'forcefield');
    rig.shields.visible = false;
    if (flat) flat.visible = false;
    const without = bytesOf(stage());
    rig.shields.visible = true;
    if (flat) flat.visible = true;
    const index = panels.length,
      x = (index % 2) * 275,
      y = Math.floor(index / 2) * 150;
    ctx.drawImage(frame, x, y, 275, 132);
    ctx.fillStyle = '#e7f7ff';
    ctx.font = '12px Arial';
    ctx.fillText(label, x + 6, y + 145);
    panels.push({
      label,
      ink: changedPixels(shown, without),
      control: changedPixels(shown, again),
      domes,
      generation: tank.forcefieldGeneration,
      attached: tank.forcefieldAttached,
    });
  };
  const tick = (n: number) => {
    for (let i = 0; i < n; i++) world.step(emptyInput());
  };
  try {
    rig.draw([tankView, tank]);
    world.pause();
    tank.forcefieldFrame = 2;
    tick(12);
    capture('Before exit · live mask and impact');
    world.resume();
    tank.status.jam = 4;
    world.jump({ x: 1, y: 0 });
    capture('Exit cleanup · wrapper detached');
    world.pause();
    tick(5);
    capture('Paused crossing · remains detached');
    world.resume();
    tank.x = world.transit!.target.x;
    tank.y = world.transit!.target.y;
    setFieldFixtureLayout(world);
    tick(1);
    world.field.enemies = [];
    capture('Arrival · passive Run still pending');
    tick(4);
    capture('Jam expires · fresh wrapper and mask');
    const fresh = {
      generation: tank.forcefieldGeneration,
      origin: tank.forcefieldStartedAt,
      artAge: tank.artAge,
    };
    world.damage(
      tank,
      1,
      createProjectile(world.nextId(), {
        owner: -1,
        enemy: true,
        kind: 'shell',
        symbol: 1723,
        x: tank.x + 40,
        y: tank.y,
        angle: 0,
        speed: 0,
        damage: 1,
      }),
    );
    world.pause();
    tick(12);
    capture('New instance · paused impact advances');
    return {
      panels,
      fresh,
      ready: tank.forcefieldReady,
    };
  } finally {
    tankView.destroy();
    rig.destroy();
    app.destroy({ removeView: true }, { children: true });
    textures.destroy();
    host.replaceChildren(canvas);
  }
}
