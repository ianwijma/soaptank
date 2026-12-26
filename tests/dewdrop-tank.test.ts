import { expect, test } from 'bun:test';
import { Texture } from 'pixi.js';
import { AssetPack } from '../src/game/assets/asset-pack';
import { catalogArt } from '../src/game/core/art/art-library';
import { PoseStore } from '../src/game/core/art/pose-store';
import { AVATARS } from '../src/game/data/catalog';
import { DEWDROP_SIZE_CLASSES } from '../src/game/render/dewdrop-atlas';
import {
  bubbleClass,
  bubbleColor,
  bubbleSide,
  composeAffine,
  newAffine,
  transformAlpha,
} from '../src/game/render/dewdrop-tank';
import { dewdropPalette } from '../src/game/render/dewdrop-palette';
import { TankView } from '../src/game/render/tank-view';
import {
  FILM_ALPHA,
  FILM_R,
  FILM_STRIDE,
  FILM_X,
  FILM_Y,
  type TankFilmHook,
} from '../src/game/render/tank-film-hook';
import { HIT_MS } from '../src/game/render/fx/hit-sequence';
import { pinRenderTime } from '../src/game/render/render-clock';
import { createTank } from '../src/game/simulation/tank';
import type { Tank } from '../src/game/core/types';

test('the bubble colour is read at the light bucket, so cache keys stay stable', () => {
  // Buckets are 1/8 apart: 0.03 and 0.1 are bucket 0 and 1, 0.02 and 0.04 are both bucket 0.
  expect(bubbleColor('enemy', 0.02)).toBe(bubbleColor('enemy', 0.04));
  expect(bubbleColor('enemy', 0)).toBe(0xf0906c);
  expect(bubbleColor('enemy', 1)).toBe(0xd85a28);
  expect(bubbleColor('player', 0.5)).toBe(dewdropPalette(0.5).player);
  expect(bubbleColor('pinata', 0)).toBe(0xb6ff63);
  expect(bubbleColor('pinata', 1)).toBe(0x5bc52e);
  // 0.52 is in the bucket of 0.5, so it has the colour of exactly 0.5, not of 0.52.
  expect(bubbleColor('player', 0.52)).toBe(dewdropPalette(0.5).player);
});

test('piñata wins over enemy, enemy over player', () => {
  expect(bubbleSide({ side: 'player' })).toBe('player');
  expect(bubbleSide({ side: 'ally' })).toBe('player');
  expect(bubbleSide({ side: 'enemy' })).toBe('enemy');
  expect(bubbleSide({ side: 'enemy', pinata: true })).toBe('pinata');
});

test('size class: the smallest bake radius that covers the screen radius, clamped', () => {
  expect(bubbleClass(5)).toEqual({ sizeClass: 0, bake: 12 });
  expect(bubbleClass(24)).toEqual({ sizeClass: 1, bake: 24 });
  expect(bubbleClass(25).bake).toBe(48);
  expect(bubbleClass(1000).bake).toBe(DEWDROP_SIZE_CLASSES.at(-1)!);
});

test('composeAffine puts the child inside the parent, also into one of its inputs', () => {
  const parent = { a: 0, b: 1, c: -1, d: 0, tx: 10, ty: 20 }; // turn 90 degrees, move
  const child = { a: 2, b: 0, c: 0, d: 2, tx: 3, ty: 0 };
  const out = composeAffine(parent, child, newAffine());
  // The child's point (1, 0) is (5, 0) in the child's parent, then (10, 25) in the grandparent.
  expect(out.a * 1 + out.c * 0 + out.tx).toBeCloseTo(10);
  expect(out.b * 1 + out.d * 0 + out.ty).toBeCloseTo(25);
  expect(composeAffine(parent, child, child)).toBe(child);
  expect(child.tx).toBeCloseTo(10);
});

test('alpha of a colour transform is multiplier plus offset, clamped', () => {
  expect(transformAlpha(0.5, 0)).toBe(0.5);
  expect(transformAlpha(0, 255)).toBe(1);
  expect(transformAlpha(2, 0)).toBe(1);
  expect(transformAlpha(-1, 0)).toBe(0);
});

const pack = new AssetPack(catalogArt),
  poses = new PoseStore(catalogArt),
  textures = { get: () => Texture.EMPTY };

/** Striker: body bubbles and weapon bubbles, all with timelines. */
const design = AVATARS.find((d) => d.id === 'A10000055')!;

/** A view with an active film, and the circles it handed over in the latest `draw`. */
function filmed(tank: Tank) {
  const view = new TankView(tank.design, pack, textures, poses);
  let circles: number[][] = [];
  const film: TankFilmHook = {
    active: true,
    beginFrame() {},
    endFrame() {},
    drawTank(_tank, _matrix, buffer, count) {
      circles = Array.from({ length: count }, (_, i) => [
        ...buffer.slice(i * FILM_STRIDE, (i + 1) * FILM_STRIDE),
      ]);
    },
  };
  view.film = film;
  const draw = () => {
    view.update(tank);
    view.drawFilm(tank);
    return circles;
  };
  return { view, draw };
}

/** The circles' places and sizes, flattened: x, y, radius of each. */
const placement = (circles: number[][]) =>
  circles.flatMap((c) => [c[FILM_X]!, c[FILM_Y]!, c[FILM_R]!]);

test('no tint, no filter or halo on a piñata, infected or not', () => {
  const tank = createTank(1, design, 'enemy');
  tank.pinata = true;
  const { view, draw } = filmed(tank);
  draw();
  const filtered = (c: any): boolean =>
    (c.filters?.length ?? 0) > 0 || c.children?.some((k: any) => filtered(k));
  expect(filtered(view.container)).toBe(false);
  expect(view.container.children.some((c) => c.blendMode === 'add')).toBe(false);
  expect(view.container.tint).toBe(0xffffff);
  for (const child of view.container.children)
    if (child.label?.startsWith('part:')) expect(child.tint).toBe(0xffffff);
  tank.status.infect = 10;
  tank.displayChildren.push('infection');
  draw();
  // The film shows the infection (decision 307, `status-mark.ts`).
  expect(view.container.tint).toBe(0xffffff);
  view.destroy();
});

test('hidden parts and a faded tank follow into the circles', () => {
  const tank = createTank(1, design, 'player');
  const { view, draw } = filmed(tank);
  const all = draw().length;
  expect(all).toBeGreaterThan(5);
  tank.hiddenParts.add(tank.design.parts[0].key);
  expect(draw().length).toBeLessThan(all);
  tank.hiddenParts.clear();
  tank.alpha = 0.5;
  const faded = draw();
  expect(faded.length).toBe(all);
  expect(Math.max(...faded.map((c) => c[FILM_ALPHA]!))).toBeLessThanOrEqual(0.5 + 1e-6);
  view.destroy();
});

test('a struck part squashes for one hit and is itself again after 0.75 of it', () => {
  const tank = createTank(1, design, 'enemy');
  const { view, draw } = filmed(tank);
  const key = tank.design.parts.find((p) => p.type < 2000)!.key;
  pinRenderTime(1000);
  const rest = placement(draw());
  view.noteHit(key, 30, 1000);
  const contact = placement(draw());
  pinRenderTime(1000 + 0.25 * HIT_MS);
  const squashed = placement(draw());
  expect(squashed.length).toBe(rest.length);
  expect(squashed).not.toEqual(rest);
  expect(contact).not.toEqual(squashed);
  pinRenderTime(1000 + 0.8 * HIT_MS);
  expect(placement(draw())).toEqual(rest);
  pinRenderTime(null);
  view.destroy();
});

test('no squash under reduced motion', () => {
  const tank = createTank(1, design, 'enemy');
  const { view, draw } = filmed(tank);
  const key = tank.design.parts.find((p) => p.type < 2000)!.key;
  pinRenderTime(1000);
  const rest = placement(draw());
  view.setReducedMotion(true);
  view.noteHit(key, 30, 1000);
  pinRenderTime(1000 + 0.25 * HIT_MS);
  expect(placement(draw())).toEqual(rest);
  pinRenderTime(null);
  view.destroy();
});

test('a degraded part eases out over 0.75 of a hit instead of vanishing at once', () => {
  const tank = createTank(1, design, 'enemy');
  const { view, draw } = filmed(tank);
  const key = tank.design.parts.find((p) => p.type < 2000)!.key;
  pinRenderTime(1000);
  const all = draw().length;
  tank.hiddenParts.add(key);
  view.noteDegrade(key, 1000);
  pinRenderTime(1000 + 0.2 * HIT_MS);
  const early = draw().map((c) => c[FILM_R]!);
  // Still there, smaller than at rest.
  expect(early.length).toBe(all);
  pinRenderTime(1000 + 0.5 * HIT_MS);
  const late = draw().map((c) => c[FILM_R]!);
  expect(Math.min(...late)).toBeLessThan(Math.min(...early));
  pinRenderTime(1000 + 0.8 * HIT_MS);
  expect(draw().length).toBeLessThan(all);
  pinRenderTime(null);
  view.destroy();
});
