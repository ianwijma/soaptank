import { importAvatarFixture } from './avatar-attachments';
import { captureCanvas } from './pixi-capture';
import { Application, Rectangle } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { STARTER } from '../../src/game/data/catalog';
import type { Tank } from '../../src/game/core/types';
import type { TankView } from '../../src/game/render/tank-view';
import { ArtTextures } from '../../src/game/render/art-textures';
import { createTank } from '../../src/game/simulation/tank';
import { World, emptyInput } from '../../src/game/simulation/world';
import { killMountedShield } from '../../src/game/simulation/shields';
import { photorealTanks } from './photoreal-tanks';

/** Production tank/protection views, retained bounds and clocks through a paused World. */
export async function showTankArtProof(pack: AssetPack, host: HTMLElement) {
  const app = new Application(),
    textures = new ArtTextures(),
    world = new World([], [], 31);
  await app.init({
    width: 200,
    height: 110,
    resolution: 2,
    backgroundAlpha: 0,
    autoStart: false,
    preference: 'webgl',
    preserveDrawingBuffer: true,
  });
  host.appendChild(app.canvas);
  world.field.enemies = [];
  world.hitTest = () => false;
  const canvas = document.createElement('canvas');
  canvas.width = 550;
  canvas.height = 450;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#0b3c5a';
  ctx.fillRect(0, 0, 550, 450);
  const panels: { label: string; ink: number; painted: number; hash: number }[] = [];
  const rig = await photorealTanks(app, pack, textures);
  const views: TankView[] = [];
  const make = (types: number[]) => {
    const tank = createTank(
      world.nextId(),
      {
        ...STARTER,
        parts: types.map((type, i) => ({
          ...STARTER.parts[0],
          key: `part-${i}`,
          type,
          x: i ? 20 : -12,
          y: 0,
          scale: 1,
          rotation: 0,
        })),
      },
      'player',
    );
    world.player = tank;
    importAvatarFixture(world);
    return tank;
  };
  const pause = (count: number) => {
    if (world.mode !== 'paused') world.pause();
    for (let i = 0; i < count; i++) world.step(emptyInput());
  };
  const tankView = async (tank: Tank) => {
    const view = rig.view(tank.design, world.poses);
    view.container.position.set(100, 55);
    views.push(view);
    await rig.ready(tank.design);
    return view;
  };
  // Draws one view alone; `protectionOnly` leaves the film (bubbles and guns) and the parts out,
  // so only the protection shows.
  const paint = (view: TankView, tank: Tank, protectionOnly = false) => {
    for (const other of views) other.container.visible = other === view;
    rig.film.visible = !protectionOnly;
    rig.forget(tank);
    // Placed first: `draw` hands the film and the dome the container's place.
    rig.drawBare([view, tank]);
    if (protectionOnly) {
      for (const child of view.container.children)
        if (child.label?.startsWith('part:')) child.visible = false;
      app.render();
    }
  };
  const stage = () =>
    captureCanvas(app.renderer, {
      target: app.stage,
      frame: new Rectangle(0, 0, 200, 110),
      resolution: 2,
    }) as HTMLCanvasElement;
  const capture = (label: string) => {
    const frame = stage();
    const pixels = frame.getContext('2d')!.getImageData(0, 0, frame.width, frame.height).data;
    let ink = 0,
      hash = 2166136261;
    for (let i = 0; i < pixels.length; i++) {
      if (i % 4 === 3 && pixels[i]) ink++;
      hash = Math.imul(hash ^ pixels[i], 16777619);
    }
    const index = panels.length,
      x = (index % 2) * 275,
      y = Math.floor(index / 2) * 150;
    ctx.drawImage(frame, x, y, 275, 150);
    const displayed = ctx.getImageData(x, y, 275, 150).data;
    let painted = 0;
    for (let i = 0; i < displayed.length; i += 4)
      if (displayed[i] !== 11 || displayed[i + 1] !== 60 || displayed[i + 2] !== 90) painted++;
    ctx.fillStyle = '#e7f7ff';
    ctx.font = '12px Arial';
    ctx.fillText(label, x + 8, y + 17);
    panels.push({ label, ink, painted, hash: hash >>> 0 });
    return ink;
  };
  try {
    // Nothing drawn counts no ink.
    rig.drawBare();
    const empty = stage()
      .getContext('2d')!
      .getImageData(0, 0, 400, 220)
      .data.filter((byte, i) => i % 4 === 3 && byte).length;

    const animated = make([1001, 2001]);
    const view = await tankView(animated);
    paint(view, animated);
    capture('Tank artwork · before pause');
    pause(12);
    paint(view, animated);
    capture('Tank artwork · 12 paused ticks');
    const live = {
      age: animated.age,
      artAge: animated.artAge,
    };

    const shield = make([1003, 3010]);
    world.fireGun(shield, shield.guns[0], emptyInput());
    shield.shieldHitAge = 0;
    shield.shieldHitClip!.age = 0;
    const shieldView = await tankView(shield);
    paint(shieldView, shield, true);
    capture('Shield · cached display-child size');
    killMountedShield(shield, shield.guns[0]);
    pause(3);
    paint(shieldView, shield, true);
    const remainingHitInk = capture('Immunity ended · hit clip remains');
    const hit = { remainingHitInk, hitAge: shield.shieldHitAge };

    const field = make([1001, 5005]);
    const fieldView = await tankView(field);
    field.forcefieldFrame = 2;
    paint(fieldView, field, true);
    capture('Forcefield · fresh full-design mask');
    const radius = world.poses.forcefieldRadius(field);
    pause(12);
    paint(fieldView, field, true);
    capture('Forcefield · paused mask and impact');
    const forcefield = {
      age: field.age,
      artAge: field.artAge,
      frame: field.forcefieldFrame,
      radius,
      cachedRadius: world.poses.forcefieldRadius(field),
    };

    let galleryHash = 2166136261;
    for (const byte of ctx.getImageData(0, 0, 550, 450).data)
      galleryHash = Math.imul(galleryHash ^ byte, 16777619);
    return {
      live,
      hit,
      forcefield,
      empty,
      panels,
      galleryHash: galleryHash >>> 0,
    };
  } finally {
    for (const view of views) view.destroy();
    rig.destroy();
    app.destroy({ removeView: true }, { children: true });
    textures.destroy();
    host.replaceChildren(canvas);
  }
}
