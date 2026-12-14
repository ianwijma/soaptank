import { expect, test } from 'bun:test';
import { Texture } from 'pixi.js';
import { AssetPack } from '../src/game/assets/asset-pack';
import { catalogArt } from '../src/game/core/art/art-library';
import { PoseStore } from '../src/game/core/art/pose-store';
import { AVATARS } from '../src/game/data/catalog';
import {
  DEWDROP_SIZE_CLASSES,
  DewdropAtlas,
  type AtlasCanvas,
  type DewdropSet,
} from '../src/game/render/dewdrop-atlas';
import {
  bubbleClass,
  bubbleColor,
  bubbleScreenRadius,
  bubbleSide,
  bubbleSpritePlacement,
  composeAffine,
  newAffine,
  transformAlpha,
  type TankLook,
} from '../src/game/render/dewdrop-tank';
import { dewdropPalette } from '../src/game/render/dewdrop-palette';
import { TankView } from '../src/game/render/tank-view';
import { HIT_MS } from '../src/game/render/fx/hit-sequence';
import { pinRenderTime } from '../src/game/render/render-clock';
import { createTank } from '../src/game/simulation/tank';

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

const circle = { x: 5, y: -3, rx: 10, ry: 10 };

test('the body sprite takes the whole matrix: centre, rotation and size', () => {
  const body = newAffine(),
    film = newAffine();
  const turn = Math.PI / 2;
  const m = {
    a: Math.cos(turn) * 2,
    b: Math.sin(turn) * 2,
    c: -Math.sin(turn) * 2,
    d: Math.cos(turn) * 2,
    tx: 7,
    ty: 9,
  };
  bubbleSpritePlacement(m, circle, 48, 0, body, film);
  // The circle's centre goes where the matrix puts (5, -3).
  expect(body.tx).toBeCloseTo(m.a * 5 + m.c * -3 + 7);
  expect(body.ty).toBeCloseTo(m.b * 5 + m.d * -3 + 9);
  // Radius 10 under scale 2 on a 48 px bake: 20 / 48 of the texture, turned by 90 degrees.
  expect(Math.hypot(body.a, body.b)).toBeCloseTo(20 / 48);
  expect(Math.atan2(body.b, body.a)).toBeCloseTo(turn);
});

test('the film is turned back by the tank, whatever the part does: the light stays fixed', () => {
  for (const tank of [0, 0.7, -2.5, Math.PI])
    for (const part of [0, 1.1, -0.4]) {
      const body = newAffine(),
        film = newAffine();
      const c = Math.cos(part) * 3,
        s = Math.sin(part) * 3;
      bubbleSpritePlacement(
        { a: c, b: s, c: -s, d: c, tx: 1, ty: 2 },
        circle,
        24,
        tank,
        body,
        film,
      );
      // Its rotation in the tank is the opposite of the tank's, so in the world it is 0.
      const world = tank + Math.atan2(film.b, film.a);
      expect(Math.cos(world)).toBeCloseTo(1);
      expect(Math.sin(world)).toBeCloseTo(0);
      // Same centre and size as the body.
      expect(film.tx).toBe(body.tx);
      expect(film.ty).toBe(body.ty);
      expect(Math.hypot(film.a, film.b)).toBeCloseTo(Math.hypot(body.a, body.b));
    }
});

test('an ellipse gives the film its mean size, and the screen radius follows the same area', () => {
  const body = newAffine(),
    film = newAffine();
  const ellipse = { x: 0, y: 0, rx: 8, ry: 2 };
  bubbleSpritePlacement({ a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, ellipse, 12, 0, body, film);
  expect(Math.hypot(body.a, body.b)).toBeCloseTo(8 / 12);
  expect(Math.hypot(body.c, body.d)).toBeCloseTo(2 / 12);
  expect(Math.hypot(film.a, film.b)).toBeCloseTo(4 / 12);
  expect(bubbleScreenRadius({ a: 2, b: 0, c: 0, d: 2, tx: 0, ty: 0 }, ellipse, 3)).toBeCloseTo(24);
});

test('alpha of a colour transform is multiplier plus offset, clamped', () => {
  expect(transformAlpha(0.5, 0)).toBe(0.5);
  expect(transformAlpha(0, 255)).toBe(1);
  expect(transformAlpha(2, 0)).toBe(1);
  expect(transformAlpha(-1, 0)).toBe(0);
});

// A canvas that accepts every call; the baking itself is checked in dewdrop-atlas.test.ts.
const stubContext: any = new Proxy(function () {}, {
  get: (_, key) =>
    typeof key === 'symbol'
      ? undefined
      : key === 'globalAlpha'
        ? 1
        : key === 'getImageData'
          ? (_x: number, _y: number, w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            })
          : stubContext,
  set: () => true,
  apply: () => stubContext,
});

function makeLook(light = 1) {
  const baked: { light: number; color: number; set?: DewdropSet }[] = [];
  const atlas = new DewdropAtlas<Texture>({
    createCanvas: (width, height): AtlasCanvas => ({
      width,
      height,
      getContext: () => stubContext,
    }),
    makeTexture: () => new Texture(),
  });
  const frames = atlas.frames.bind(atlas);
  atlas.frames = (l, c, set) => {
    baked.push({ light: l, color: c, set });
    return frames(l, c, set);
  };
  const look: TankLook = { look: 'new', atlas, light: () => light, resolution: () => 1 };
  return { look, atlas, baked };
}

const pack = new AssetPack(catalogArt),
  poses = new PoseStore(catalogArt),
  textures = { get: () => Texture.EMPTY };

/** Striker: body bubbles and weapon bubbles, all with timelines. */
const design = AVATARS.find((d) => d.id === 'A10000055')!;

test('a tank view in the new look draws every bubble as a body and a film sprite', () => {
  const { look } = makeLook();
  const tank = createTank(1, design, 'player');
  const view = new TankView(tank.design, pack, textures, poses, look);
  view.container.scale.set(2);
  view.update(tank);
  const visible = (layer: typeof view.bodyLayer) => layer.children.filter((c) => c.visible);
  expect(view.look).toBe('new');
  expect(visible(view.bodyLayer).length).toBeGreaterThan(5);
  expect(visible(view.filmLayer).length).toBe(visible(view.bodyLayer).length);
  // Bodies first, then films, both after every part and before shields and marks.
  const kids = view.container.children;
  const labels = kids.map((c) => c.label);
  const lastPart = labels.map((l) => l?.startsWith('part:')).lastIndexOf(true);
  expect(kids.indexOf(view.bodyLayer)).toBe(lastPart + 1);
  expect(kids.indexOf(view.filmLayer)).toBe(lastPart + 2);
  // The new look draws no filter at all on the tank: no glow, no wash.
  const filtered = (c: any): boolean =>
    (c.filters?.length ?? 0) > 0 || c.children?.some((k: any) => filtered(k));
  expect(filtered(view.container)).toBe(false);
  // Updating again leaves the order alone and reuses the sprites.
  const count = view.bodyLayer.children.length;
  view.update(tank);
  expect(view.bodyLayer.children.length).toBe(count);
  expect(view.container.children.map((c) => c.label)).toEqual(labels);
  view.destroy();
});

test('the film of every bubble stays unturned in the world while the tank turns', () => {
  const { look } = makeLook();
  const tank = createTank(1, design, 'player');
  const view = new TankView(tank.design, pack, textures, poses, look);
  tank.rotation = 40;
  view.update(tank);
  // The film layer turns back by the tank's rotation; each film has none of its own.
  expect(Math.cos(view.container.rotation + view.filmLayer.rotation)).toBeCloseTo(1, 5);
  const films = view.filmLayer.children.filter((c) => c.visible);
  expect(films.length).toBeGreaterThan(0);
  for (const film of films) expect(film.rotation).toBe(0);
  // A film sits where its body does once the tank's turn is applied: the body's tank-space
  // centre turned forward by the tank's rotation.
  const bodies = view.bodyLayer.children.filter((c) => c.visible);
  const cos = Math.cos(view.container.rotation),
    sin = Math.sin(view.container.rotation);
  for (const [i, film] of films.entries()) {
    const body = bodies[i]!;
    expect(film.x).toBeCloseTo(cos * body.x - sin * body.y, 5);
    expect(film.y).toBeCloseTo(sin * body.x + cos * body.y, 5);
  }
  view.destroy();
});

test('the colour follows the side, piñata first, and the light bucket', () => {
  const colors = (side: 'player' | 'enemy', pinata: boolean, light: number) => {
    const { look, baked } = makeLook(light);
    const tank = createTank(1, design, side);
    if (pinata) tank.pinata = true;
    const view = new TankView(tank.design, pack, textures, poses, look);
    view.update(tank);
    view.destroy();
    return baked.filter((b) => b.set !== 'weapon').map((b) => b.color);
  };
  expect(colors('player', false, 1)).toEqual([dewdropPalette(1).player]);
  expect(colors('enemy', false, 1)).toEqual([0xd85a28]);
  expect(colors('enemy', false, 0)).toEqual([0xf0906c]);
  expect(colors('enemy', true, 1)).toEqual([0x5bc52e]);
  expect(colors('player', true, 0)).toEqual([0xb6ff63]);
});

test('weapon leaves pick the gold-ring set on every side, piñata included (#161)', () => {
  for (const [side, pinata] of [
    ['player', false],
    ['enemy', false],
    ['enemy', true],
  ] as const) {
    const { look, baked } = makeLook(1);
    const tank = createTank(1, design, side);
    if (pinata) tank.pinata = true;
    const view = new TankView(tank.design, pack, textures, poses, look);
    view.update(tank);
    const weapon = baked.filter((b) => b.set === 'weapon');
    expect(weapon).toEqual([{ light: 1, color: dewdropPalette(1).weapon, set: 'weapon' }]);
    expect(dewdropPalette(1).weapon).toBe(0xc08a0a);
    expect(dewdropPalette(0).weapon).toBe(0xe8bb5a);
    view.destroy();
  }
});

test('no enemy tint, no piñata wash or halo in the new look; infection still tints', () => {
  const { look } = makeLook();
  const tank = createTank(1, design, 'enemy');
  tank.pinata = true;
  const view = new TankView(tank.design, pack, textures, poses, look);
  view.update(tank);
  expect(view.container.filters ?? []).toHaveLength(0);
  expect(view.container.children.some((c) => c.blendMode === 'add')).toBe(false);
  expect(view.container.tint).toBe(0xffffff);
  for (const child of view.container.children)
    if (child.label?.startsWith('part:')) expect(child.tint).toBe(0xffffff);
  tank.status.infect = 10;
  tank.displayChildren.push('infection');
  view.update(tank);
  expect(view.container.tint).toBe(0xb1ed80);
  view.destroy();
});

test('hidden parts and a faded tank follow into the sprites', () => {
  const { look } = makeLook();
  const tank = createTank(1, design, 'player');
  const view = new TankView(tank.design, pack, textures, poses, look);
  view.update(tank);
  const all = view.bodyLayer.children.filter((c) => c.visible).length;
  tank.hiddenParts.add(tank.design.parts[0].key);
  view.update(tank);
  expect(view.bodyLayer.children.filter((c) => c.visible).length).toBeLessThan(all);
  tank.hiddenParts.clear();
  tank.alpha = 0.5;
  view.update(tank);
  const alphas = view.bodyLayer.children.filter((c) => c.visible).map((c) => c.alpha);
  expect(alphas.length).toBe(all);
  expect(Math.max(...alphas)).toBeLessThanOrEqual(0.5 + 1e-6);
  view.destroy();
});

test('the classic view has no bubble sprites and draws as before', () => {
  const tank = createTank(1, design, 'enemy');
  const view = new TankView(tank.design, pack, textures, poses);
  view.update(tank);
  expect(view.look).toBe('classic');
  expect(view.bodyLayer.parent).toBeNull();
  expect(view.filmLayer.parent).toBeNull();
  expect(view.bodyLayer.children.length).toBe(0);
  // The classic warm tint of hostile weapon parts is still there.
  const weapon = tank.design.parts.findIndex((p) => p.type >= 2000);
  expect(weapon).toBeGreaterThanOrEqual(0);
  const root = view.container.children.find(
    (c) => c.label === `part:${tank.design.parts[weapon].key}`,
  )!;
  expect(root.tint).toBe(0xffe6cc);
  view.destroy();
});

/** The visible body sprites' placement, flattened: x, y, scale x, scale y of each. */
const placement = (view: TankView) =>
  view.bodyLayer.children
    .filter((c) => c.visible)
    .flatMap((c) => [c.x, c.y, c.scale.x, c.scale.y]);

test('a struck part squashes for one hit and is itself again after 0.75 of it (new look)', () => {
  const { look } = makeLook();
  const tank = createTank(1, design, 'enemy');
  const view = new TankView(tank.design, pack, textures, poses, look);
  const key = tank.design.parts.find((p) => p.type < 2000)!.key;
  pinRenderTime(1000);
  view.update(tank);
  const rest = placement(view);
  view.noteHit(key, 30, 1000);
  view.update(tank);
  const contact = placement(view);
  pinRenderTime(1000 + 0.25 * HIT_MS);
  view.update(tank);
  const squashed = placement(view);
  expect(squashed.length).toBe(rest.length);
  expect(squashed).not.toEqual(rest);
  expect(contact).not.toEqual(squashed);
  pinRenderTime(1000 + 0.8 * HIT_MS);
  view.update(tank);
  expect(placement(view)).toEqual(rest);
  pinRenderTime(null);
  view.destroy();
});

test('no squash under reduced motion, and a tank view of the classic look ignores hits', () => {
  const { look } = makeLook();
  const tank = createTank(1, design, 'enemy');
  const view = new TankView(tank.design, pack, textures, poses, look);
  const key = tank.design.parts.find((p) => p.type < 2000)!.key;
  pinRenderTime(1000);
  view.update(tank);
  const rest = placement(view);
  view.setReducedMotion(true);
  view.noteHit(key, 30, 1000);
  pinRenderTime(1000 + 0.25 * HIT_MS);
  view.update(tank);
  expect(placement(view)).toEqual(rest);
  view.destroy();
  const classic = new TankView(tank.design, pack, textures, poses);
  classic.noteHit(key, 30, 1000);
  classic.noteDegrade(key, 1000);
  classic.update(tank);
  expect(classic.bodyLayer.children.length).toBe(0);
  pinRenderTime(null);
  classic.destroy();
});

test('a degraded part eases out over 0.75 of a hit instead of vanishing at once', () => {
  const { look } = makeLook();
  const tank = createTank(1, design, 'enemy');
  const view = new TankView(tank.design, pack, textures, poses, look);
  const key = tank.design.parts.find((p) => p.type < 2000)!.key;
  const count = () => view.bodyLayer.children.filter((c) => c.visible).length;
  pinRenderTime(1000);
  view.update(tank);
  const all = count();
  tank.hiddenParts.add(key);
  view.noteDegrade(key, 1000);
  pinRenderTime(1000 + 0.2 * HIT_MS);
  view.update(tank);
  // Still drawn, smaller than at rest.
  expect(count()).toBe(all);
  const early = view.bodyLayer.children.filter((c) => c.visible).map((c) => c.scale.x);
  pinRenderTime(1000 + 0.5 * HIT_MS);
  view.update(tank);
  const late = view.bodyLayer.children.filter((c) => c.visible).map((c) => c.scale.x);
  expect(Math.min(...late)).toBeLessThan(Math.min(...early));
  pinRenderTime(1000 + 0.8 * HIT_MS);
  view.update(tank);
  expect(count()).toBeLessThan(all);
  pinRenderTime(null);
  view.destroy();
});
