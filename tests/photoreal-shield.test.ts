import { expect, test } from 'bun:test';
import { Graphics, Texture } from 'pixi.js';
import { AssetPack } from '../src/game/assets/asset-pack';
import { catalogArt } from '../src/game/core/art/art-library';
import { PoseStore } from '../src/game/core/art/pose-store';
import type { FxRecord } from '../src/game/core/types';
import { AVATARS } from '../src/game/data/catalog';
import { DewdropAtlas, type AtlasCanvas } from '../src/game/render/dewdrop-atlas';
import type { TankLook } from '../src/game/render/dewdrop-tank';
import { filmColour, matrixScale, ShieldLayer } from '../src/game/render/photoreal/shield-layer';
import {
  circleOfHit,
  dropletCount,
  droplets,
  flashAlpha,
  FLASH_FRAMES,
  hitAngle,
  HIT_FRAMES,
  MAX_HITS,
  rippleAlpha,
  rippleHalfArc,
  rippleRadius,
  ShieldHits,
} from '../src/game/render/photoreal/shield-state';
import type {
  FilmMatrix,
  FilmTank,
  ShieldCircle,
  TankShieldHook,
} from '../src/game/render/tank-film-hook';
import { TankView } from '../src/game/render/tank-view';
import { createTank } from '../src/game/simulation/tank';

// Decision 232: in the photoreal look the shield bubble reacts where a shot hits it. The sim emits a
// `shield-hit` record; the renderer forwards it, the shield layer keeps up to 8 hits per tank, aged
// in render frames, and today's flat circle is left out only while the photoreal shield is active.

const record = (over: Partial<FxRecord>): FxRecord => ({
  kind: 'shield-hit',
  x: 0,
  y: 0,
  field: '0,0',
  tankId: 1,
  part: null,
  angle: 0,
  size: 50,
  frame: 10,
  ...over,
});
const centre = { x: 100, y: 200 };
const at = () => centre;

test('only shield-hit records are taken, one hit each, on the tank they name', () => {
  const hits = new ShieldHits();
  const noted = hits.note(
    [
      record({ x: 150, y: 200 }),
      record({ kind: 'hit', x: 10, y: 10 }),
      record({ kind: 'pop' }),
      record({ tankId: 7, x: 100, y: 150 }),
    ],
    at,
  );
  expect(noted).toBe(2);
  expect(hits.of(1)).toHaveLength(1);
  expect(hits.of(7)).toHaveLength(1);
  expect(hits.of(2)).toHaveLength(0);
  expect(hits.count).toBe(2);
});

test('the hit angle is seen from the centre: right is 0, down (y grows down) a quarter turn', () => {
  expect(hitAngle({ x: 150, y: 200 }, centre)).toBeCloseTo(0, 6);
  expect(hitAngle({ x: 100, y: 250 }, centre)).toBeCloseTo(Math.PI / 2, 6);
  expect(hitAngle({ x: 50, y: 200 }, centre)).toBeCloseTo(Math.PI, 6);
  expect(hitAngle({ x: 100, y: 150 }, centre)).toBeCloseTo(-Math.PI / 2, 6);
  const hits = new ShieldHits();
  hits.note([record({ x: 100, y: 250 })], at);
  expect(hits.of(1)[0]!.angle).toBeCloseTo(Math.PI / 2, 6);
  expect(hits.of(1)[0]!.radius).toBe(50);
});

test('without the tank the hit is on the side the shot came from', () => {
  const hits = new ShieldHits();
  // A shot travelling right (0 degrees) hit the left of the shield.
  hits.note([record({ angle: 0 })], () => undefined);
  expect(Math.cos(hits.of(1)[0]!.angle)).toBeCloseTo(-1, 6);
});

test('hits age by drawn frames, start at age 0 and are forgotten after the ripple', () => {
  const hits = new ShieldHits();
  hits.add(1, 0, 50);
  expect(hits.of(1)[0]!.age).toBe(0);
  for (let i = 0; i < 5; i++) hits.tick();
  hits.add(1, 1, 50);
  expect(hits.of(1).map((h) => h.age)).toEqual([5, 0]);
  for (let i = 0; i < HIT_FRAMES - 5; i++) hits.tick();
  // The first is over, the second is not.
  expect(hits.of(1).map((h) => h.age)).toEqual([HIT_FRAMES - 5]);
  for (let i = 0; i < 5; i++) hits.tick();
  expect(hits.count).toBe(0);
});

test('several hits at once are all kept, and past 8 the oldest are dropped', () => {
  const hits = new ShieldHits();
  for (let i = 0; i < 5; i++) hits.add(1, i, 50);
  expect(hits.of(1)).toHaveLength(5);
  for (let i = 5; i < 12; i++) hits.add(1, i, 50);
  expect(MAX_HITS).toBe(8);
  expect(hits.of(1)).toHaveLength(MAX_HITS);
  // Oldest first: hits 0 to 3 are gone.
  expect(hits.of(1).map((h) => h.angle)).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
  // The cap is per tank.
  hits.add(2, 0, 50);
  expect(hits.of(1)).toHaveLength(MAX_HITS);
  expect(hits.of(2)).toHaveLength(1);
});

test('a hit is on the circle whose radius is nearest', () => {
  expect(circleOfHit({ radius: 50 }, [90, 52])).toBe(1);
  expect(circleOfHit({ radius: 80 }, [90, 52])).toBe(0);
  expect(circleOfHit({ radius: 50 }, [])).toBe(-1);
});

test('the reaction: a ripple that spreads and fades, a short sheen, 3 to 5 droplets', () => {
  const r = 50;
  expect(rippleRadius(r, 0)).toBe(0);
  let last = 0;
  for (let age = 1; age <= 26; age++) {
    expect(rippleRadius(r, age)).toBeGreaterThan(last);
    last = rippleRadius(r, age);
  }
  expect(last).toBeCloseTo(1.5 * r, 6);
  expect(rippleAlpha(0)).toBe(1);
  expect(rippleAlpha(26)).toBe(0);
  // Over the dome the ring is a half circle at first and shrinks to nothing at 2 r.
  expect(rippleHalfArc(r, 0)).toBeCloseTo(Math.PI / 2, 6);
  expect(rippleHalfArc(r, r)).toBeCloseTo(Math.acos(0.5), 6);
  expect(rippleHalfArc(r, 2 * r)).toBe(0);
  expect(flashAlpha(0)).toBe(1);
  expect(flashAlpha(FLASH_FRAMES)).toBe(0);
  expect(FLASH_FRAMES).toBeGreaterThanOrEqual(6);
  expect(FLASH_FRAMES).toBeLessThanOrEqual(10);
  for (let seed = 0; seed < 1; seed += 0.05) {
    const n = dropletCount(seed);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(5);
    const hit = { angle: 0.3, radius: r, age: 0, seed };
    expect(droplets(hit)).toHaveLength(n);
    // They fly outward and are gone before the ripple is.
    const early = droplets({ ...hit, age: 3 }).map((d) => d.distance);
    const later = droplets({ ...hit, age: 9 }).map((d) => d.distance);
    expect(Math.min(...early)).toBeGreaterThan(0);
    for (const [i, d] of later.entries()) expect(d).toBeGreaterThan(early[i] ?? 0);
    expect(droplets({ ...hit, age: HIT_FRAMES })).toHaveLength(0);
  }
});

test('the same seed gives the same droplets, a different one does not', () => {
  const a = droplets({ angle: 0, radius: 50, age: 4, seed: 0.3 });
  const b = droplets({ angle: 0, radius: 50, age: 4, seed: 0.3 });
  const c = droplets({ angle: 0, radius: 50, age: 4, seed: 0.7 });
  expect(a).toEqual(b);
  expect(a).not.toEqual(c);
});

test('the film colour runs round the hues and the matrix scale ignores the tank turn', () => {
  expect(filmColour(0)).not.toBe(filmColour(0.5));
  expect(filmColour(0)).toBe(filmColour(1));
  const turned: FilmMatrix = { a: 0, b: 1.5, c: -1.5, d: 0, tx: 0, ty: 0 };
  expect(matrixScale(turned)).toBeCloseTo(1.5, 6);
});

// -- The classic circle and the tank view ------------------------------------------------------

function makeLook(): TankLook {
  const atlas = new DewdropAtlas<Texture>({
    createCanvas: (width, height): AtlasCanvas => ({
      width,
      height,
      getContext: () => stubContext,
    }),
    makeTexture: () => new Texture(),
  });
  return { look: 'new', atlas, light: () => 1, resolution: () => 1 };
}

const pack = new AssetPack(catalogArt),
  poses = new PoseStore(catalogArt),
  textures = { get: () => Texture.EMPTY };
const design = AVATARS.find((d) => d.id === 'A10000055')!;

class Spy implements TankShieldHook {
  frames = 0;
  taken: { tank: FilmTank; circles: ShieldCircle[]; matrix: FilmMatrix }[] = [];
  constructor(public active: boolean) {}
  beginFrame() {
    this.frames++;
  }
  draw(tank: FilmTank, circles: readonly ShieldCircle[], matrix: FilmMatrix) {
    this.taken.push({ tank, circles: circles.map((c) => ({ ...c })), matrix: { ...matrix } });
  }
  endFrame() {}
}

function shielded() {
  const tank = createTank(1, design, 'player');
  tank.shield = 25;
  tank.shieldDiameter = 100;
  tank.displayChildren.push('shield-film');
  return tank;
}

/** How many drawing instructions today's flat shield circle holds. */
function classicCircle(view: TankView) {
  const circle = view.container.children.find((c) => c.label === 'shield-film') as Graphics;
  return circle.context.instructions.length;
}

test('today’s flat shield circle is drawn without the photoreal shield and left out only with it', () => {
  const tank = shielded();
  // No hook: today's circle.
  const plain = new TankView(tank.design, pack, textures, poses, makeLook());
  plain.update(tank);
  expect(classicCircle(plain)).toBeGreaterThan(0);
  plain.drawShield(tank);
  // A hook that is not active changes nothing and is given nothing.
  const waiting = new TankView(tank.design, pack, textures, poses, makeLook());
  const idle = new Spy(false);
  waiting.shieldHook = idle;
  waiting.update(tank);
  expect(classicCircle(waiting)).toBe(classicCircle(plain));
  waiting.drawShield(tank);
  expect(idle.taken).toHaveLength(0);
  // An active hook: no flat circle, and the circle goes to the hook at the same radius.
  const view = new TankView(tank.design, pack, textures, poses, makeLook());
  const spy = new Spy(true);
  view.shieldHook = spy;
  view.update(tank);
  expect(classicCircle(view)).toBe(0);
  view.container.position.set(30, 40);
  view.container.scale.set(2);
  view.drawShield(tank);
  expect(spy.taken).toHaveLength(1);
  expect(spy.taken[0]!.tank).toBe(tank);
  expect(spy.taken[0]!.circles).toEqual([{ radius: 50, alpha: tank.alpha }]);
  expect(spy.taken[0]!.matrix.tx).toBe(30);
  expect(spy.taken[0]!.matrix.ty).toBe(40);
  expect(matrixScale(spy.taken[0]!.matrix)).toBeCloseTo(2, 6);
  // A tank without a shield hands over nothing.
  const bare = createTank(2, design, 'enemy');
  const other = new TankView(bare.design, pack, textures, poses, makeLook());
  other.shieldHook = spy;
  other.update(bare);
  other.drawShield(bare);
  expect(spy.taken).toHaveLength(1);
  for (const v of [plain, waiting, view, other]) v.destroy();
});

test('the shield layer is active only when its photoreal look is ready, and ticks once per frame', () => {
  let ready = false;
  const layer = new ShieldLayer(() => ready);
  expect(layer.active).toBe(false);
  ready = true;
  expect(layer.active).toBe(true);
  layer.noteFx([record({ x: 150, y: 200 })], at);
  layer.beginFrame();
  layer.endFrame();
  layer.beginFrame();
  layer.endFrame();
  expect(layer.hits.of(1)[0]!.age).toBe(2);
  layer.destroy();
  expect(layer.active).toBe(false);
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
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
