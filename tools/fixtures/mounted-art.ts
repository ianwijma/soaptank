import { importAvatarFixture } from './avatar-attachments';
import { Application, Rectangle } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { hitPart } from '../../src/game/core/art/tank-shapes';
import { STARTER } from '../../src/game/data/catalog';
import { ArtTextures } from '../../src/game/render/art-textures';
import { createTank } from '../../src/game/simulation/tank';
import { World, emptyInput } from '../../src/game/simulation/world';
import { photorealTanks } from './photoreal-tanks';
import { bytesOf, hashBytes } from './picture-pixels';
import { captureCanvas } from './pixi-capture';

/** Two real mounted guns, independently fired through a paused production World. */
export async function showMountedArt(pack: AssetPack, host: HTMLElement) {
  const app = new Application(),
    textures = new ArtTextures(),
    world = new World([], [], 23);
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
  world.field.enemies = [];
  world.player = createTank(
    world.nextId(),
    {
      ...STARTER,
      parts: [0, 1].map((i) => ({
        ...STARTER.parts[1],
        key: `massive-${i}`,
        type: 3008,
        x: i ? 62 : -62,
        y: 0,
        scale: 1,
        rotation: 0,
      })),
    },
    'player',
  );
  importAvatarFixture(world);
  const tank = world.player,
    rig = await photorealTanks(app, pack, textures),
    view = rig.view(tank.design, world.poses);
  view.container.position.set(125, 60);
  await rig.ready(tank.design);
  world.pause();
  const canvas = document.createElement('canvas');
  canvas.width = 550;
  canvas.height = 450;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#0b3c5a';
  ctx.fillRect(0, 0, 550, 450);
  const panels: {
    label: string;
    frames: number[];
    hash: number;
    again: number;
    guns: number[][];
    extraContact: number;
  }[] = [];
  /** Where the steel of each mount is: the box of the solid pixels of its half, in half pixels. */
  const steel = (bytes: Uint8ClampedArray, width: number) => {
    const boxes = [0, 1].map(() => [Infinity, Infinity, -Infinity, -Infinity]);
    for (let i = 0; i < bytes.length / 4; i++) {
      if (bytes[i * 4 + 3]! < 240) continue;
      const x = i % width,
        y = Math.floor(i / width),
        box = boxes[x < width / 2 ? 0 : 1]!;
      box[0] = Math.min(box[0]!, x);
      box[1] = Math.min(box[1]!, y);
      box[2] = Math.max(box[2]!, x);
      box[3] = Math.max(box[3]!, y);
    }
    return boxes;
  };
  const samples = Array.from({ length: 70 * 60 }, (_, i) => ({
    x: (i % 70) * 2 - 125,
    y: Math.floor(i / 70) * 2 - 60,
  }));
  const idle = samples.map((p) => hitPart(world.poses, tank, tank.guns[0].part, p.x, p.y));
  const picture = () => {
    rig.forget(tank);
    rig.draw([view, tank]);
    return captureCanvas(app.renderer, {
      target: app.stage,
      frame: new Rectangle(0, 0, 250, 120),
      resolution: 2,
    }) as HTMLCanvasElement;
  };
  /** The same picture with the drawing told of no charge: what the charge is measured against. */
  const atRest = () => {
    const records = tank.guns.map((g) => g.charge);
    for (const g of tank.guns) g.charge = undefined;
    const frame = picture();
    tank.guns.forEach((g, i) => (g.charge = records[i]));
    return frame;
  };
  /**
   * What the charge paints in each mount's half: the pixels that differ from the rest picture,
   * with their mean colour.
   */
  const chargePaint = (bytes: Uint8ClampedArray, rest: Uint8ClampedArray, width: number) => {
    const halves = [0, 1].map(() => ({ pixels: 0, red: 0, green: 0, blue: 0 }));
    for (let i = 0; i < bytes.length; i += 4) {
      let off = 0;
      for (let c = 0; c < 4; c++) off = Math.max(off, Math.abs(bytes[i + c]! - rest[i + c]!));
      if (off <= 24) continue;
      const half = halves[(i / 4) % width < width / 2 ? 0 : 1]!;
      half.pixels++;
      half.red += bytes[i]!;
      half.green += bytes[i + 1]!;
      half.blue += bytes[i + 2]!;
    }
    for (const half of halves)
      for (const c of ['red', 'green', 'blue'] as const)
        half[c] = Math.round(half[c] / (half.pixels || 1));
    return halves;
  };
  const measure = () => {
    const frame = picture();
    return chargePaint(bytesOf(frame), bytesOf(atRest()), frame.width);
  };
  const capture = (label: string) => {
    const frame = picture();
    const bytes = bytesOf(frame),
      still = bytesOf(atRest());
    const frames = tank.guns.map(
      (g) =>
        [...world.poses.partClip(tank, g.part).children.values()].find(
          (c) => c.placement.name === 'bullet_mc',
        )!.clip.frame,
    );
    const extraContact = samples.filter(
      (p, i) => !idle[i] && hitPart(world.poses, tank, tank.guns[0].part, p.x, p.y),
    ).length;
    const index = panels.length,
      x = (index % 2) * 275,
      y = Math.floor(index / 2) * 150;
    ctx.drawImage(frame, x, y, 275, 132);
    ctx.fillStyle = '#e7f7ff';
    ctx.font = '12px Arial';
    ctx.fillText(label, x + 6, y + 145);
    const hash = hashBytes(bytes);
    panels.push({
      label,
      frames,
      hash,
      again: hashBytes(bytesOf(picture())),
      // The charge's own paint is left out: this is where the steel is.
      guns: steel(still, frame.width),
      extraContact,
    });
  };
  const tick = (count: number) => {
    for (let i = 0; i < count; i++) world.step(emptyInput());
  };
  const fire = (index: number) => world.fireGun(tank, tank.guns[index], emptyInput());
  try {
    // Explicitly enter/run the initial stop before the part-call trigger's play().
    // This gallery controls initialized charges, not first-constructor trigger timing.
    world.advanceArtwork();
    capture('Idle · both charges stopped');
    fire(0);
    tick(8);
    capture('First mount · 8 paused ticks');
    fire(1);
    tick(6);
    fire(0);
    capture('Second mount · independent phase');
    const firstPlayAge = tank.guns[0].mountedPlay!.age;
    tick(13);
    capture('First stopped · second still charging');
    tick(7);
    capture('Second mount · empty frame27');
    tick(1);
    fire(0);
    tick(6);
    capture('First mount · new charge');
    const cloneFrame = [
      ...world.poses.forcefieldPartClip(tank, tank.guns[0].part).children.values(),
    ].find((c) => c.placement.name === 'bullet_mc')!.clip.frame;
    const clocks = { age: tank.age, artAge: tank.artAge };
    // The charge is drawn from the pending shot, which moves only while the game runs. The shots
    // fired above are still pending: let them leave.
    world.resume();
    tick(60);
    const painted = () => measure().map((half) => half.pixels);
    // Each mount's charge on its own, and both standing still while paused.
    const rest = painted();
    fire(0);
    tick(8);
    const first = painted();
    fire(1);
    tick(8);
    const both = painted();
    world.pause();
    tick(30);
    const held = painted();
    world.resume();
    tick(60);
    // One whole charge of the first mount, for each side's colour: growing, full, then gone.
    fire(0);
    // Only the first mount charges, so whatever differs from rest, in either half, is its charge.
    const course = [4, 9, 12, 15].map((steps) => {
      tick(steps);
      const [player, enemy] = (['player', 'enemy'] as const).map((side) => {
        tank.side = side;
        const [left, right] = measure();
        tank.side = 'player';
        return { ...left!, pixels: left!.pixels + right!.pixels };
      });
      return { player: player!, enemy: enemy! };
    });
    return {
      panels,
      firstPlayAge,
      cloneFrame,
      ...clocks,
      mounts: { rest, first, both, held },
      course,
    };
  } finally {
    view.destroy();
    rig.destroy();
    app.destroy({ removeView: true }, { children: true });
    textures.destroy();
    host.replaceChildren(canvas);
  }
}
