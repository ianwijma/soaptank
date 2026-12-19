// Browser side of the beam picture (decision 241): a Pixi page that draws a player beam, an enemy
// beam and a heal beam with the REAL shot layer (`src/game/render/photoreal/shot-layer.ts`), no
// mock-up, each ending on a mock bubble (a CSS disc) so the burst at the hit shows.
// `capture_beam_lab.ts` bundles this file, serves it and takes the pictures. Rendering only.
import { Application } from 'pixi.js';
import { ShotLayer } from '../../../src/game/render/photoreal/shot-layer';

/** One cell: the emitter is 40 px from the left, the beam 120 px long, a target bubble at its end. */
const CELL_W = 220;
const CELL_H = 64;
const BEAM_LEN = 120;
const EMITTER_X = 40;
const ROWS = [
  { name: 'player beam', kind: 'beam', enemy: false },
  { name: 'enemy beam', kind: 'beam', enemy: true },
  { name: 'heal beam', kind: 'healBeam', enemy: false },
] as const;

let app: Application | undefined;

async function ensureApp(width: number, height: number): Promise<Application> {
  if (!app) {
    app = new Application();
    await app.init({
      width,
      height,
      backgroundAlpha: 0,
      antialias: false,
      resolution: 1,
      preference: 'webgl',
      autoStart: false,
    });
    document.getElementById('stage')!.appendChild(app.canvas);
  }
  app.renderer.resize(width, height);
  return app;
}

/**
 * Draws the three beams at `zoom` with the depth light `light` (1 shallow, 0 deep) after `frames`
 * drawn frames (the beam animation counts frames). `angle` turns the beams (degrees; 0 = right).
 */
async function drawBeams(zoom: number, light: number, frames: number) {
  const width = CELL_W * zoom,
    height = CELL_H * ROWS.length * zoom;
  const stage = document.getElementById('stage')!;
  stage.style.width = `${width}px`;
  stage.style.height = `${height}px`;
  stage.querySelectorAll('.target').forEach((n) => n.remove());
  ROWS.forEach((_, i) => {
    const cy = (i * CELL_H + CELL_H / 2) * zoom,
      cx = (EMITTER_X + BEAM_LEN) * zoom,
      r = 15 * zoom;
    const disc = document.createElement('div');
    disc.className = 'target';
    disc.style.cssText = `position:absolute;left:${cx - r + 4 * zoom}px;top:${cy - r}px;width:${2 * r}px;height:${2 * r}px;border-radius:50%;
      background:radial-gradient(circle at 35% 30%, rgba(255,255,255,0.55), rgba(255,255,255,0.12) 45%, rgba(180,210,230,0.18) 70%, rgba(255,255,255,0.45) 100%);
      box-shadow:inset 0 0 ${3 * zoom}px rgba(255,255,255,0.6);pointer-events:none`;
    stage.appendChild(disc);
  });
  const a = await ensureApp(width, height);
  a.stage.removeChildren().forEach((child) => child.destroy({ children: true }));
  const layer = new ShotLayer();
  layer.root.scale.set(zoom);
  a.stage.addChild(layer.root);
  const place = { x: 0, y: 0, scale: 1 };
  for (let frame = 0; frame < frames; frame++) {
    layer.begin();
    ROWS.forEach((row, i) => {
      layer.draw(
        place,
        {
          uid: i + 1,
          enemy: row.enemy,
          kind: row.kind,
          radius: 2,
          angle: 0,
          x: EMITTER_X,
          y: i * CELL_H + CELL_H / 2,
          beamLength: BEAM_LEN,
        },
        undefined,
        light,
      );
    });
    layer.end();
  }
  a.renderer.render(a.stage);
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
}

declare global {
  interface Window {
    drawBeams: typeof drawBeams;
  }
}
window.drawBeams = drawBeams;
