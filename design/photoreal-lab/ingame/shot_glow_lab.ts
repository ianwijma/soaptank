// Browser side of the shot-glow picture (decision 226): a Pixi page that draws a blue slug, a pink
// slug, a torpedo and a banded slug with the REAL shot layer. `capture_shot_glow.ts` bundles this
// file (its `../../../src/` imports come from the repo it draws from: HEAD for "after", a
// before-worktree for "before"),
// serves it and takes the pictures. Rendering only.
import { Application } from 'pixi.js';
import { ShotLayer } from '../../../src/game/render/photoreal/shot-layer';
import { CELL_H, CELL_W, COLS, ITEMS, ROWS } from './shot_glow_items';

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

/** Draws the items at `zoom` (1 or 3) with the depth light `light` (1 shallow, 0 deep). */
async function drawSheet(zoom: number, light: number) {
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
  // Ten frames: the shots leave a wake along the way.
  for (let frame = 0; frame < 10; frame++) {
    layer.begin();
    ITEMS.forEach((item, i) => {
      const cx = (i % COLS) * CELL_W + CELL_W / 2,
        cy = Math.floor(i / COLS) * CELL_H + CELL_H / 2 - 4;
      const x = cx + 16 + (frame - 9) * 5;
      const base = {
        uid: i + 1,
        enemy: item.enemy ?? false,
        kind: item.kind,
        status: item.status,
        radius: 2,
        symbol: item.symbol,
        artScale: 1,
        angle: 0,
        x,
        y: cy,
      };
      layer.draw(place, base, { x, y: cy, angles: [0] }, light);
    });
    layer.end();
  }
  a.renderer.render(a.stage);
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
}

declare global {
  interface Window {
    drawGlowSheet: typeof drawSheet;
  }
}
window.drawGlowSheet = drawSheet;
