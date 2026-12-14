import { Application, Sprite, Text, Texture } from 'pixi.js';
import { makeFilm } from '../../design/style-lab/styles/_film-kit.js';
import { worldConfig } from '../../design/style-lab/styles/_world-film.js';
import { DEWDROP_SIZE_CLASSES, DewdropAtlas, lensTone } from '../../src/game/render/dewdrop-atlas';
import { dewdropPalette } from '../../src/game/render/dewdrop-palette';

const WIDTH = 2480;
const HEIGHT = 1320;
const ROW = HEIGHT / 3;
const LIGHTS = [1, 0.5, 0];
const hex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** Mock `shellFilm`, baked body and tinted body, side by side for three lights and five sizes. */
export async function showDewdropAtlas(host: HTMLElement) {
  const app = new Application();
  await app.init({ width: WIDTH, height: HEIGHT, background: 0x000000, antialias: false });
  // The page frame is 550 x 450; this fixture covers the whole viewport at 1:1.
  host.style.cssText = `position:fixed;left:0;top:0;z-index:10;margin:0;width:${WIDTH}px;height:${HEIGHT}px`;
  app.canvas.style.width = `${WIDTH}px`;
  app.canvas.style.height = `${HEIGHT}px`;
  host.replaceChildren(app.canvas);
  const atlas = new DewdropAtlas({ mipmaps: false, maxBuckets: LIGHTS.length * 2 });
  // Mock bubbles and the row tones live on one plain canvas under the atlas sprites.
  const mock = document.createElement('canvas');
  mock.width = WIDTH;
  mock.height = HEIGHT;
  const g = mock.getContext('2d')!;
  const sprites: Sprite[] = [];
  const labels: Text[] = [];
  const groupWidths = DEWDROP_SIZE_CLASSES.map((r) => 6.3 * r);
  const gap = 12;
  const total = groupWidths.reduce((a, b) => a + b, 0) + gap * (groupWidths.length - 1);
  LIGHTS.forEach((light, row) => {
    const palette = dewdropPalette(light);
    const tone = lensTone(light);
    const top = row * ROW;
    g.fillStyle = hex(tone);
    g.fillRect(0, top, WIDTH, ROW);
    const film = makeFilm(worldConfig(light, 'x', 'x', '', 'D')).shellFilm;
    const frames = atlas.frames(light, palette.player);
    const white = atlas.frames(light);
    const cy = top + 200;
    let x = (WIDTH - total) / 2;
    const dark = palette.uiLight;
    const label = (text: string, lx: number, ly: number) => {
      const t = new Text({
        text,
        style: { fontSize: 18, fill: dark ? 0x0b3a52 : 0xe6f0fb, fontFamily: 'sans-serif' },
      });
      t.anchor.set(0.5, 0);
      t.position.set(lx, ly);
      labels.push(t);
    };
    label(`light ${light}`, 70, top + 8);
    DEWDROP_SIZE_CLASSES.forEach((r, i) => {
      const step = 2.1 * r;
      // Whole pixels, so the sprites never sample outside their frame.
      const cx = Math.round(x + step / 2);
      const stepPx = Math.round(step);
      film(g, cx, cy, r, { color: hex(palette.player), seed: 0.5 }, { px: 1, rot: 0 });
      const place = (texture: Texture, px: number, tint: number) => {
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5);
        sprite.position.set(px, cy);
        sprite.tint = tint;
        sprites.push(sprite);
      };
      place(frames.body[i]!, cx + stepPx, 0xffffff);
      place(frames.film[i]!, cx + stepPx, 0xffffff);
      place(white.body[i]!, cx + 2 * stepPx, palette.player);
      place(white.film[i]!, cx + 2 * stepPx, 0xffffff);
      if (i === DEWDROP_SIZE_CLASSES.length - 1) {
        label('mock', cx, cy + r + 6);
        label('baked', cx + stepPx, cy + r + 6);
        label('tint', cx + 2 * stepPx, cy + r + 6);
      }
      x += groupWidths[i]! + gap;
    });
  });
  const background = new Sprite(Texture.from(mock));
  app.stage.addChild(background, ...sprites, ...labels);
  app.render();
  return {
    buckets: atlas.size,
    sizeClasses: [...DEWDROP_SIZE_CLASSES],
    atlasSize: { width: atlas.layout.width, height: atlas.layout.height },
  };
}
