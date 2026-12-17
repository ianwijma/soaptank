// Browser side of the special-shots picture (decisions 206 to 208): a Pixi page that draws the 14
// special kinds, a rocket and the banded sticky, ink and jam slugs with the REAL shot layer
// (`src/game/render/photoreal/shot-layer.ts`), no mock-up. `capture_special_shots.ts` bundles this
// file, serves it and takes the pictures. Rendering only.
import { Application } from 'pixi.js';
import { ShotLayer } from '../../../src/game/render/photoreal/shot-layer';
import { CELL_H, CELL_W, COLS, ITEMS, ROWS } from './special_shots_items';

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
 * Draws the sheet at `zoom` (1 or 3) with the depth light `light` (1 shallow, 0 deep). `side`
 * picks the colour of every item that has no side of its own: 0 player, 1 enemy.
 */
async function drawSheet(zoom: number, light: number, side: 0 | 1) {
  const width = COLS * CELL_W * zoom,
    height = ROWS * CELL_H * zoom;
  const stage = document.getElementById('stage')!;
  stage.style.width = `${width}px`;
  stage.style.height = `${height}px`;
  const a = await ensureApp(width, height);
  a.stage.removeChildren().forEach((child) => child.destroy({ children: true }));
  const layer = new ShotLayer();
  layer.root.scale.set(zoom);
  a.stage.addChild(layer.root);
  const place = { x: 0, y: 0, scale: 1 };
  // Ten frames: the moving shots (the slugs and the rocket) leave a wake along the way.
  for (let frame = 0; frame < 10; frame++) {
    layer.begin();
    ITEMS.forEach((item, i) => {
      const cx = (i % COLS) * CELL_W + CELL_W / 2,
        cy = Math.floor(i / COLS) * CELL_H + CELL_H / 2 - 4;
      const enemy = item.enemy ?? side === 1;
      const base = {
        uid: i + 1,
        enemy,
        kind: item.kind,
        status: item.status,
        radius: 2,
        angle: 0,
        x: cx,
        y: cy,
      };
      const moving = item.kind === 'shell' || item.kind === 'rocket';
      if (moving) {
        const x = cx + 16 + (frame - 9) * 5;
        layer.draw(place, { ...base, x }, { x, y: cy, angles: [0] }, light);
      } else if (item.kind === 'beam' || item.kind === 'healBeam') {
        layer.draw(place, { ...base, x: cx - 30, beamLength: 62 }, undefined, light);
      } else if (item.kind === 'turret') {
        layer.draw(place, { ...base, x: cx + 12, build: 4 }, undefined, light, {
          tether: { x: cx - 36, y: cy + 14 },
        });
      } else if (item.kind === 'whip') {
        const whip = Array.from({ length: 10 }, (_, k) => ({
          x: cx - 38 + k * 8.4,
          y: cy + Math.sin(k * 0.75) * 9,
        }));
        layer.draw(place, base, undefined, light, { whip });
      } else if (item.kind === 'grow') {
        layer.draw(place, { ...base, artScale: 1.7, artAlpha: 0.9 }, undefined, light);
      } else {
        layer.draw(place, base, undefined, light);
      }
    });
    layer.end();
  }
  a.renderer.render(a.stage);
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
}

declare global {
  interface Window {
    drawSheet: typeof drawSheet;
  }
}
window.drawSheet = drawSheet;
