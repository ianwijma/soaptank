import { expect, test } from 'bun:test';
import { Texture } from 'pixi.js';
import { AssetPack } from '../src/game/assets/asset-pack';
import { catalogArt } from '../src/game/core/art/art-library';
import { PoseStore } from '../src/game/core/art/pose-store';
import { triggerMassiveCharge } from '../src/game/core/mounted-art';
import type { Tank } from '../src/game/core/types';
import { PARTS, STARTER } from '../src/game/data/catalog';
import { DewdropAtlas, type AtlasCanvas } from '../src/game/render/dewdrop-atlas';
import { GunArtFilter, forEachCollar } from '../src/game/render/photoreal/collars';
import { filmCircles } from '../src/game/render/photoreal/picture-request';
import type { FilmMatrix, FilmTank, TankFilmHook } from '../src/game/render/tank-film-hook';
import { gunBubble } from '../src/game/render/tank-shapes';
import { TankView } from '../src/game/render/tank-view';
import { createTank } from '../src/game/simulation/tank';

// Decision 235: a gun that stands still is drawn in the same place. The old gun art breathes, so
// its bubbles trade places in size, and some art adds or takes away bubbles as it plays (the
// Massive Cannon's charge, the Sapper Drone): the gun stays on one bubble through all of it.

const still: FilmMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const pack = new AssetPack(catalogArt),
  textures = { get: () => Texture.EMPTY };
const look = () => ({
  look: 'new' as const,
  atlas: new DewdropAtlas<Texture>({
    createCanvas: (width, height): AtlasCanvas => ({
      width,
      height,
      getContext: () =>
        new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) as never,
    }),
    makeTexture: () => new Texture(),
  }),
  light: () => 1,
  resolution: () => 1,
});

const GUNS = PARTS.filter((part) => part.id >= 2000 && gunBubble(part.id));
const designOf = (type: number, key: string) => ({
  ...STARTER,
  id: key,
  parts: [{ ...STARTER.parts[0]!, key, type, x: 0, y: 0, rotation: 0, scale: 1 }],
});

/** A lone gun: its art runs as in play, and `place` is where the film and the collar put the gun. */
function rig(type: number, key = 'gun') {
  const tank: Tank = createTank(900, designOf(type, key), 'player'),
    poses = new PoseStore(catalogArt),
    view = new TankView(tank.design, pack, textures, poses, look()),
    filter = new GunArtFilter();
  let place = { x: NaN, y: NaN },
    counted = 0;
  const film: TankFilmHook = {
    active: true,
    beginFrame() {},
    endFrame() {},
    drawTank(_tank: FilmTank, _matrix, circles, count) {
      counted = count;
      const art = filter.apply(circles, count, () => true);
      expect(art.count).toBe(1);
      forEachCollar(still, art.circles, art.count, ({ x, y }) => (place = { x, y }));
      // The collar finds the same bubble in the whole list (a gun whose model is not in yet).
      forEachCollar(still, circles, count, ({ x, y }) => expect({ x, y }).toEqual(place));
    },
  };
  view.film = film;
  poses.create(tank);
  let age = 0;
  return {
    tank,
    step() {
      tank.artAge = age++;
      poses.exit(tank, age);
    },
    charge: () => triggerMassiveCharge(tank.guns[0]!, tank.artAge),
    draw() {
      view.update(tank);
      view.drawFilm(tank);
      return { ...place, count: counted };
    },
    destroy: () => view.destroy(),
  };
}
const away = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

test('the Massive Cannon stays put through its charge, also when frames are skipped', () => {
  let most = 0;
  const counts = new Set<number>();
  for (const every of [1, 2, 3, 7])
    for (let run = 0; run < 25; run++) {
      const gun = rig(3008, `gun${run}`);
      for (let i = 0; i <= run * 9; i++) gun.step();
      const rest = gun.draw();
      gun.charge();
      // The whole charge (27 frames), the shot, and well after it.
      for (let i = 1; i <= 80; i++) {
        gun.step();
        if (i % every) continue;
        const now = gun.draw();
        counts.add(now.count);
        most = Math.max(most, away(now, rest));
      }
      gun.destroy();
    }
  // The charge really was there: its circles came and went.
  expect([...counts].sort((a, b) => a - b)).toEqual([9, 17, 18]);
  // (The art itself moves the bubble by less than a tenth of a pixel.)
  expect(most).toBeLessThan(0.2);
});

test('it stays put when a charge is broken off, and when the tank is first drawn during one', () => {
  for (const frames of [5, 13, 20, 25]) {
    const gun = rig(3008);
    gun.step();
    const rest = gun.draw();
    gun.charge();
    for (let i = 0; i < frames; i++) gun.step();
    expect(gun.draw().count).toBeGreaterThan(9);
    gun.tank.guns[0]!.mountedPlay = undefined;
    for (let i = 0; i < 40; i++) {
      gun.step();
      expect(away(gun.draw(), rest)).toBeLessThan(0.2);
    }
    gun.destroy();
    const late = rig(3008);
    late.step();
    late.charge();
    for (let i = 0; i < frames; i++) late.step();
    expect(away(late.draw(), rest)).toBeLessThan(0.2);
    late.destroy();
  }
});

test('no gun changes its place as its art plays, and it sits where a still picture has it', () => {
  expect(GUNS.length).toBeGreaterThan(70);
  for (const { id } of GUNS) {
    const card = filmCircles(designOf(id, 'gun'));
    let rest = { x: NaN, y: NaN };
    forEachCollar(still, card.circles, card.count, ({ x, y }) => (rest = { x, y }));
    const gun = rig(id);
    let most = 0;
    for (let age = 0; age < 300; age++) {
      gun.step();
      if (age % 3 === 0) most = Math.max(most, away(gun.draw(), rest));
    }
    // (The Seeker Carrier's 40 px bubble drifts by half a pixel.)
    expect(most, String(id)).toBeLessThan(0.8);
    gun.destroy();
  }
});
