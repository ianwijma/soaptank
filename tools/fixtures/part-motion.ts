import { Application, Rectangle } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { catalogArt } from '../../src/game/core/art/art-library';
import { PoseStore } from '../../src/game/core/art/pose-store';
import type { Tank } from '../../src/game/core/types';
import { PARTS, STARTER } from '../../src/game/data/catalog';
import { FILM_STRIDE } from '../../src/game/render/tank-film-hook';
import type { TankView } from '../../src/game/render/tank-view';
import { ArtTextures } from '../../src/game/render/art-textures';
import { createTank } from '../../src/game/simulation/tank';
import { photorealTanks } from './photoreal-tanks';
import { bytesOf, hashBytes } from './picture-pixels';
import { captureCanvas } from './pixi-capture';

/** Sampled procedural part trees, as the photoreal film and its guns paint them. */
export async function showPartMotion(pack: AssetPack, host: HTMLElement, bodies = false) {
  const textures = new ArtTextures();
  const poses = new PoseStore(catalogArt);
  const app = new Application();
  await app.init({
    width: 142,
    height: 70,
    resolution: 2,
    backgroundAlpha: 0,
    autoStart: false,
    preference: 'webgl',
    preserveDrawingBuffer: true,
  });
  host.appendChild(app.canvas);
  const rig = await photorealTanks(app, pack, textures);
  const parts = PARTS.filter((p) =>
    bodies ? p.id < 2000 : (p.id >= 4000 && p.id < 5000) || (p.id >= 6001 && p.id <= 6005),
  );
  const canvas = document.createElement('canvas');
  canvas.width = 1100;
  canvas.height = Math.ceil(parts.length / 4) * 120;
  canvas.style.height = `${canvas.height / 2}px`;
  host.style.height = `${canvas.height / 2}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#24566a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // The longest body clip is Air Bladder2445 with340 frames. Sample beyond its
  // loop boundary as well as the shorter tentacle/sliding/wiggle cycles.
  const phases = bodies
    ? [1, 10, 25, 40, 80, 121, 180, 240, 270, 340, 360, 400]
    : [1, 10, 20, 25, 40, 60];
  const results = [];
  // The whole stage, film and guns included, with the tank at its middle.
  const picture = (view: TankView, tank: Tank) => {
    rig.forget(tank);
    const { bubbles } = rig.drawBare([view, tank]);
    const frame = captureCanvas(app.renderer, {
      target: app.stage,
      frame: new Rectangle(0, 0, 142, 70),
      resolution: 2,
    }) as HTMLCanvasElement;
    // What the views handed the film: a part which the picture does not show can still move here.
    const { filmCircles, filmUsed } = view as unknown as {
      filmCircles: Float64Array;
      filmUsed: number;
    };
    const circles = JSON.stringify(Array.from(filmCircles.slice(0, filmUsed * FILM_STRIDE)));
    return { frame, bubbles, circles };
  };
  try {
    for (const [index, definition] of parts.entries()) {
      const part = {
        ...STARTER.parts[1],
        key: `reference-${definition.id}`,
        type: definition.id,
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
      };
      const tank = createTank(500, { ...STARTER, parts: [part] }, 'player');
      // This fixture owns the pose, so it creates it and steps it, as the world's artwork pass does.
      poses.create(tank);
      poses.exit(tank, 1);
      const view = rig.view(tank.design, poses);
      view.container.position.set(71, 35);
      await rig.ready(tank.design);
      const bounds = pack.clipScriptBounds(poses.partClip(tank, part));
      const previewScale = bounds ? Math.min(1, 48 / Math.max(bounds.width, bounds.height)) : 1;
      view.container.scale.set(previewScale);
      const frames = [];
      let control = false;
      try {
        for (const age of phases) {
          tank.artAge = age - 1;
          poses.exit(tank, age);
          const { frame, bubbles, circles } = picture(view, tank);
          if (age === 10)
            ctx.drawImage(frame, (index % 4) * 275, Math.floor(index / 4) * 120 + 20, 137.5, 67.8);
          frames.push({ age, hash: hashBytes(bytesOf(frame)), bubbles, circles });
        }
        // The last state drawn once more gives the same picture.
        control = hashBytes(bytesOf(picture(view, tank).frame)) === frames.at(-1)!.hash;
      } finally {
        view.destroy();
      }
      const x = (index % 4) * 275,
        y = Math.floor(index / 4) * 120;
      ctx.fillStyle = '#e7f7ff';
      ctx.font = '12px Arial';
      ctx.fillText(definition.name, x + 5, y + 15);
      results.push({
        id: definition.id,
        previewScale,
        control,
        circles: new Set(frames.map((frame) => frame.circles)).size,
        frames: frames.map(({ age, hash, bubbles }) => ({ age, hash, bubbles })),
      });
    }
    const opacity = await (async () => {
      const tank = createTank(
        501,
        {
          ...STARTER,
          parts: [
            { ...STARTER.parts[0], type: 1003, x: -40, y: 0, scale: 1 },
            { ...STARTER.parts[1], type: 4001, x: 40, y: 0, scale: 1 },
          ],
        },
        'player',
      );
      const view = rig.view(tank.design, poses);
      view.container.position.set(71, 35);
      await rig.ready(tank.design);
      // All the paint of each half of the picture: the body on the left, the weapon on the right.
      const sample = (alpha: number) => {
        tank.alpha = alpha;
        const bytes = bytesOf(picture(view, tank).frame),
          paint = [0, 0];
        for (let i = 3; i < bytes.length; i += 4) paint[(i >> 2) % 284 < 142 ? 0 : 1] += bytes[i]!;
        return paint;
      };
      try {
        const full = sample(1),
          half = sample(0.5);
        return half.map((a, i) => a / full[i]!);
      } finally {
        view.destroy();
      }
    })();
    return { bodies, results, opacity };
  } finally {
    rig.destroy();
    app.destroy({ removeView: true }, { children: true });
    textures.destroy();
    host.replaceChildren(canvas);
  }
}
