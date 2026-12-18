// Browser side of the gun-sizes picture (decision 227): a Pixi page that draws, per weapon, either
// the New look (the part's bubbles from its layout, and its shot as a drop of `shotRadius`) or the
// photoreal look (the REAL gun layer on the part's own bubble, and the REAL shot layer's shot), at
// one scale for every weapon. `capture_gun_sizes.ts` bundles this file with the repo root it draws
// from (HEAD = after, a before-worktree = before), serves it and takes the pictures. Rendering only.
import { Application, Graphics, type WebGLRenderer } from 'pixi.js';
import { partLayout } from '../../../src/game/assets/part-art';
import ART from '../../../src/game/data/projectile-art.json';
import { WEAPONS } from '../../../src/game/data/weapons';
import { shotRadius } from '../../../src/game/render/dewdrop-shots';
import { barrelHeading } from '../../../src/game/render/photoreal/collars';
import { GunLive } from '../../../src/game/render/photoreal/gun-live';
import { ShotLayer } from '../../../src/game/render/photoreal/shot-layer';
import { FILM_STRIDE } from '../../../src/game/render/tank-film-hook';
import { CELL_H, CELL_W, ORIGIN, SHOT_AT, WEAPONS_SHOWN, ZOOM } from './gun_sizes_items';

let app: Application | undefined;
let guns: GunLive | undefined;

async function ensureApp(): Promise<Application> {
  const width = Math.round(CELL_W * ZOOM),
    height = Math.round(CELL_H * ZOOM * WEAPONS_SHOWN.length);
  if (!app) {
    app = new Application();
    await app.init({
      width,
      height,
      backgroundAlpha: 0,
      antialias: true,
      resolution: 1,
      preference: 'webgl',
      autoStart: false,
    });
    document.getElementById('stage')!.appendChild(app.canvas);
  }
  const stage = document.getElementById('stage')!;
  stage.style.width = `${width}px`;
  stage.style.height = `${height}px`;
  return app;
}

/** The bubbles of a part as (x, y, r) in the part's own pixels, as `sizes.ts` measured them. */
function bubbles(type: number) {
  return (partLayout(type)?.bubbles ?? []).map((b) => {
    const m = b.matrix;
    return {
      x: m.a * b.x + m.c * b.y + m.tx / 20,
      y: m.b * b.x + m.d * b.y + m.ty / 20,
      r: Math.sqrt(Math.abs((m.a * m.d - m.b * m.c) * b.rx * b.ry)),
    };
  });
}

function ring(g: Graphics, x: number, y: number, r: number) {
  g.circle(x, y, r).fill({ color: 0x9fd0ff, alpha: 0.16 }).stroke({ width: 1.2, color: 0xeaf6ff, alpha: 0.7 });
}

const shotOf = (id: number) => {
  const spec = WEAPONS[id]!,
    art = (ART as Record<string, { symbol: number; scale: number }>)[id]!;
  return {
    uid: id,
    enemy: false,
    kind: spec.kind ?? 'shell',
    radius: 2 * (spec.size ?? 1),
    symbol: art.symbol,
    artScale: art.scale,
    angle: 0,
    heading: 0,
    age: 0,
    orbit: 0,
    x: 0,
    y: 0,
  };
};

/** Draws every weapon's cell in `mode`: 'new' (the New look) or 'photo' (the photoreal look). */
async function drawColumn(mode: 'new' | 'photo' | 'exact') {
  const a = await ensureApp();
  a.stage.removeChildren().forEach((child) => child.destroy({ children: true }));
  const world = a.stage.addChild(new Graphics());
  world.scale.set(ZOOM);
  const rows = WEAPONS_SHOWN.map((type, i) => ({
    type,
    ox: ORIGIN.x,
    oy: i * CELL_H + ORIGIN.y,
    sx: SHOT_AT.x,
    sy: i * CELL_H + SHOT_AT.y,
    bubbles: bubbles(type),
  }));
  if (mode === 'new') {
    for (const row of rows) {
      for (const b of row.bubbles) ring(world, row.ox + b.x, row.oy + b.y, b.r);
      const r = shotRadius({ ...shotOf(row.type), heading: 0, age: 0, orbit: 0 } as never);
      ring(world, row.sx, row.sy, r);
    }
    a.renderer.render(a.stage);
    return;
  }
  const shots = new ShotLayer();
  const container = a.stage.addChild(shots.root);
  container.scale.set(ZOOM);
  guns ??= new GunLive('live', (a.renderer as WebGLRenderer).gl as WebGL2RenderingContext, a.renderer as WebGLRenderer);
  const gun = guns;
  a.stage.addChild(gun.root);
  gun.root.scale.set(ZOOM);
  gun.setLight(1);
  // The film round each gun: the part's own (biggest) bubble.
  for (const row of rows) {
    const big = row.bubbles.reduce((p, q) => (q.r > p.r ? q : p));
    ring(world, row.ox + big.x, row.oy + big.y, big.r);
  }
  const frame = (shotFrame: number) => {
    gun.begin();
    for (const [i, row] of rows.entries()) {
      const circles = new Float64Array(row.bubbles.length * FILM_STRIDE);
      row.bubbles.forEach((b, k) => {
        const o = k * FILM_STRIDE;
        circles.set([b.x, b.y, b.r, 0, row.type, -barrelHeading(row.type), 1], o);
      });
      gun.addTank(
        { uid: i + 1, side: 'player', design: { parts: [{ scale: 1 }] } } as never,
        { a: 1, b: 0, c: 0, d: 1, tx: row.ox, ty: row.oy },
        circles,
        row.bubbles.length,
      );
    }
    gun.end();
    shots.begin();
    for (const [i, row] of rows.entries()) {
      const x = row.sx + (shotFrame - 9) * 5;
      shots.draw({ x: 0, y: 0, scale: 1 }, { ...shotOf(row.type), uid: i + 1, x, y: row.sy }, { x, y: row.sy, angles: [0] }, 1);
    }
    shots.end();
    a.renderer.render(a.stage);
  };
  // The models load and go up to the GPU one per frame: draw until every gun is in.
  for (let n = 0; n < 600 && (n < 3 || gun.pending(WEAPONS_SHOWN)); n++) {
    frame(9);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  for (let f = 0; f < 10; f++) frame(f);
  if (mode === 'exact') {
    // The New look's outlines over the photoreal art, faint: the bubble cluster and the bullet.
    const outline = a.stage.addChild(new Graphics());
    outline.scale.set(ZOOM);
    for (const row of rows) {
      for (const b of row.bubbles)
        outline.circle(row.ox + b.x, row.oy + b.y, b.r).stroke({ width: 0.8, color: 0xffffff, alpha: 0.55 });
      const r = shotRadius({ ...shotOf(row.type), heading: 0, age: 0, orbit: 0 } as never);
      outline.circle(row.sx, row.sy, r).stroke({ width: 0.8, color: 0xffffff, alpha: 0.55 });
    }
    a.renderer.render(a.stage);
  }
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
}

declare global {
  interface Window {
    drawColumn: typeof drawColumn;
  }
}
window.drawColumn = drawColumn;
