import { Application, Container, Graphics, Text } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Look, Tank, TankDesign } from '../../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES } from '../../src/game/data/catalog';
import { DewdropAtlas, lensTone } from '../../src/game/render/dewdrop-atlas';
import { dewdropPalette } from '../../src/game/render/dewdrop-palette';
import type { TankLook } from '../../src/game/render/dewdrop-tank';
import { ArtTextures } from '../../src/game/render/art-textures';
import { previewScale } from '../../src/game/render/tank-shapes';
import { TankView } from '../../src/game/render/tank-view';
import { createTank } from '../../src/game/simulation/tank';
import { World } from '../../src/game/simulation/world';

const WIDTH = 1280;
const HEIGHT = 800;
const LIGHTS = [1, 0.5, 0];
const ROWS: { id: string; side: Tank['side']; pinata?: boolean }[] = [
  { id: 'A10000055', side: 'player' }, // Striker
  { id: 'A10000043', side: 'player' }, // Hellbug
  { id: 'A10000082', side: 'player' }, // Maelstrom
  { id: 'A10000082', side: 'enemy' },
  { id: 'A10000082', side: 'enemy', pinata: true },
];

/**
 * Three built-in tanks at three world lights (columns: 1, 0.5, 0), each column on the water tone of
 * its light, plus Maelstrom as an enemy and as a piñata. Time is frozen at the tank's first frame,
 * so the picture is the same every run. In the classic look the same tanks are drawn the classic
 * way. Fixture bundle only.
 */
export async function showDewdropTanks(pack: AssetPack, host: HTMLElement) {
  const look = (DEFAULT_SETTINGS as { look: Look }).look === 'new';
  const app = new Application(),
    textures = new ArtTextures(),
    world = new World([], [], 31),
    // Nine bakes (3 lights x player, enemy, piñata) are alive at once.
    atlas = new DewdropAtlas({ maxBuckets: 12 });
  await app.init({
    width: WIDTH,
    height: HEIGHT,
    resolution: 2,
    background: 0x000000,
    autoStart: false,
    preference: 'webgl',
    preserveDrawingBuffer: true,
  });
  host.style.cssText = `position:fixed;left:0;top:0;z-index:10;margin:0;width:${WIDTH}px;height:${HEIGHT}px`;
  app.canvas.style.width = `${WIDTH}px`;
  app.canvas.style.height = `${HEIGHT}px`;
  host.replaceChildren(app.canvas);
  const all = [...AVATARS, ...ENEMIES, ...BOSSES];
  const colW = WIDTH / LIGHTS.length,
    rowH = HEIGHT / ROWS.length;
  const views: TankView[] = [],
    tanks: Tank[] = [];
  const cells: { name: string; side: string; light: number; bubbles: number }[] = [];
  try {
    LIGHTS.forEach((light, col) => {
      const palette = dewdropPalette(light),
        tone = new Graphics().rect(col * colW, 0, colW, HEIGHT).fill(lensTone(light));
      app.stage.addChild(tone);
      const tankLook: TankLook = {
        look: 'new',
        atlas,
        light: () => light,
        resolution: () => 2,
      };
      ROWS.forEach((row, r) => {
        const design: TankDesign = all.find((d) => d.id === row.id)!;
        const tank = createTank(world.nextId(), design, row.side);
        if (row.pinata) tank.pinata = true;
        const view = new TankView(
          tank.design,
          pack,
          textures,
          world.poses,
          look ? tankLook : undefined,
        );
        const holder = new Container();
        holder.position.set(col * colW + colW / 2, r * rowH + rowH / 2 + 6);
        const scale = previewScale(design, rowH - 24);
        view.container.scale.set(scale);
        holder.addChild(view.container);
        app.stage.addChild(holder);
        views.push(view);
        const label = new Text({
          text: `${design.name} · ${row.pinata ? 'pinata' : row.side} · light ${light}`,
          style: { fontSize: 13, fill: palette.ui.text, fontFamily: 'sans-serif' },
        });
        label.position.set(col * colW + 8, r * rowH + 4);
        app.stage.addChild(label);
        tanks.push(tank);
        cells.push({
          name: design.name,
          side: row.pinata ? 'pinata' : row.side,
          light,
          bubbles: 0,
        });
      });
    });
    // The first render lets Pixi know the stage matrix; the second update then picks every size
    // class the screen needs, and the second render draws it.
    for (const [i, view] of views.entries()) view.update(tanks[i]!);
    app.render();
    for (const [i, view] of views.entries()) {
      view.update(tanks[i]!);
      cells[i]!.bubbles = view.bodyLayer.children.filter((c) => c.visible).length;
    }
    app.render();
    return { look: look ? 'new' : 'classic', cells };
  } finally {
    // The page keeps what the canvas shows; copy it out before the live app goes.
    const copy = document.createElement('canvas');
    copy.width = WIDTH * 2;
    copy.height = HEIGHT * 2;
    copy.style.cssText = `width:${WIDTH}px;height:${HEIGHT}px`;
    copy.getContext('2d')!.drawImage(app.canvas, 0, 0, WIDTH * 2, HEIGHT * 2);
    host.replaceChildren(copy);
    for (const view of views) view.destroy();
    atlas.destroy();
    app.destroy({ removeView: false }, { children: true });
    textures.destroy();
  }
}
