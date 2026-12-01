import {
  CONTACT_IDENTITY,
  contactTransform,
  descendContact,
} from '../src/game/core/art/contact-transform';
import { expect, test } from 'bun:test';
import { AssetPack } from '../src/game/assets/asset-pack';
import type { SpriteInfo } from '../src/game/core/art/art-types';
import { ArtClip } from '../src/game/core/art/art-clip';
import { STARTER, partById } from '../src/game/data/catalog';
import { createTank } from '../src/game/simulation/tank';
import { protectionScale } from '../src/game/core/protection-size';
import { INFECTED_ART } from '../src/game/data/status-art';
import { geometricHit } from '../src/game/simulation/world';

test('the headless contact fallback keeps hidden attached parts hittable', () => {
  const tank = createTank(1, { ...STARTER, parts: [STARTER.parts[0]] }, 'enemy'),
    part = tank.design.parts[0];
  expect(geometricHit(tank, part.x, part.y)).toBe(true);
  tank.hiddenParts.add(part.key);
  expect(geometricHit(tank, part.x, part.y)).toBe(true);
  tank.removedParts = new Set(tank.design.parts.map((p) => p.key));
  expect(geometricHit(tank, part.x, part.y)).toBe(false);
});

test('zero-alpha children still contact through retained transforms, but masks do not hit independently', () => {
  const pack = new AssetPack();
  const matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  const sprites: SpriteInfo[] = [
    {
      id: 90000,
      frameCount: 1,
      placements: [
        {
          charId: 23,
          depth: 1,
          frame: 1,
          matrix: { ...matrix, tx: 200, ty: 400 },
          color: { mult: [1, 1, 1, 0], add: [0, 0, 0, 0] },
        },
      ],
    },
    {
      id: 90001,
      frameCount: 1,
      placements: [
        { charId: 23, depth: 1, frame: 1, matrix, clipDepth: 2 },
        { charId: 21, depth: 2, frame: 1, matrix: { ...matrix, tx: -130, ty: -130 } },
      ],
    },
    {
      id: 90002,
      frameCount: 1,
      placements: [{ charId: 23, depth: 1, frame: 1, matrix, clipDepth: 2 }],
    },
  ];
  Object.assign(pack, { sprites: new Map(sprites.map((s) => [s.id, s])) });
  const pose = (id: number) => {
    const clip = new ArtClip(id, pack);
    clip.advance(1);
    return clip;
  };
  expect(pack.hitClip(pose(90000), 10, 20)).toBe(true);
  expect(pack.hitClip(pose(90000), 0, 0)).toBe(false);
  expect(pack.hitClip(pose(90001), 0, 0)).toBe(true);
  expect(pack.hitClip(pose(90001), 5, 5)).toBe(false);
  expect(pack.hitClip(pose(90002), 0, 0)).toBe(false);
});

test('hidden and alpha-zero tank parts retain contact while removed parts do not', () => {
  const pack = new AssetPack(),
    body = { ...STARTER.parts[0], type: 1001, x: 0, y: 0, scale: 1 };
  // Supply opaque paint so the pre-fix provider passes the visible baseline first.
  Object.assign(pack, {
    leaves: new Map([
      [
        679,
        {
          x: 6,
          y: 6,
          width: 1,
          height: 1,
          resolution: 1,
          canvas: { width: 1, height: 1 } as HTMLCanvasElement,
          pixels: new Uint8ClampedArray([7, 129, 180, 255]),
          url: '',
        },
      ],
    ]),
    sprites: new Map([
      [
        partById(1001)!.symbol,
        {
          id: 680,
          frameCount: 1,
          placements: [
            {
              charId: 679,
              depth: 2,
              frame: 1,
              matrix: { a: 1, b: 0, c: 0, d: 1, tx: -130, ty: -130 },
            },
          ],
        },
      ],
    ]),
  });
  const tank = createTank(1, { ...STARTER, parts: [body] }, 'enemy');
  expect(pack.hitTest(tank, 0, 0)).toBe(true);
  tank.hiddenParts.add(body.key);
  tank.alpha = 0;
  expect(pack.hitTest(tank, 0, 0)).toBe(true);
  tank.removedParts.add(body.key);
  expect(pack.hitTest(tank, 0, 0)).toBe(false);
});

test('a rotated, scaled part keeps the contact result it had at zoom 1, with no zoom input', () => {
  const pack = new AssetPack(),
    body = { ...STARTER.parts[0], type: 1001, x: 10, y: 0, scale: 2, rotation: 0 };
  // One opaque pixel at the part origin: a 1px square, so 2px at the part's scale.
  // Leaf 99000 has no numeric artwork, so the pixel alone decides.
  Object.assign(pack, {
    leaves: new Map([
      [
        99000,
        {
          x: 6,
          y: 6,
          width: 1,
          height: 1,
          resolution: 1,
          canvas: { width: 1, height: 1 } as HTMLCanvasElement,
          pixels: new Uint8ClampedArray([7, 129, 180, 255]),
          url: '',
        },
      ],
    ]),
    sprites: new Map([
      [
        partById(1001)!.symbol,
        {
          id: 680,
          frameCount: 1,
          placements: [
            {
              charId: 99000,
              depth: 2,
              frame: 1,
              matrix: { a: 1, b: 0, c: 0, d: 1, tx: -130, ty: -130 },
            },
          ],
        },
      ],
    ]),
  });
  const tank = createTank(1, { ...STARTER, parts: [body] }, 'enemy', 100, 50);
  tank.rotation = 90; // The part center moves to (100, 60).
  for (const [x, y, expected] of [
    [100, 60, true],
    [100.8, 60, true],
    [101.2, 60, false],
    [100, 60.8, true],
    [100, 61.2, false],
  ] as const) {
    expect(pack.hitTest(tank, x, y)).toBe(expected);
    expect(pack.hitPart(tank, tank.design.parts[0], x, y)).toBe(expected);
  }
});

test('protection contact uses the same initial size assignment as painting', () => {
  const bounds = { width: 100, height: 80 };
  expect(protectionScale(bounds, 200)).toEqual({ x: 2, y: 2.5 });
  expect(protectionScale(bounds, 200, true)).toEqual({ x: 2, y: 2 });
  expect(protectionScale(bounds, NaN)).toEqual({ x: 1, y: 1 });
  expect(protectionScale(bounds, -1)).toEqual({ x: 1, y: 1 });
});

test('infection retains independent scripted child phases and shares a stable stage-clock tree', () => {
  const pack = new AssetPack(),
    matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
  const sprites: SpriteInfo[] = [
    {
      id: INFECTED_ART,
      frameCount: 1,
      placements: Array.from({ length: 9 }, (_, i) => ({
        charId: 1737,
        depth: i * 2 + 1,
        frame: 1,
        matrix,
      })),
    },
    { id: 1737, frameCount: 18, placements: [] },
  ];
  Object.assign(pack, { sprites: new Map(sprites.map((s) => [s.id, s])) });
  const tank = createTank(14, STARTER, 'enemy'),
    clip = pack.infectionClip(tank);
  expect(new Set([...clip.children.values()].map((c) => c.clip.frame)).size).toBeGreaterThan(1);
  tank.artAge = 12;
  expect(pack.infectionClip(tank)).toBe(clip);
  expect(clip.age).toBe(13);
  tank.infectStartedAt = 12;
  expect(pack.infectionClip(tank)).not.toBe(clip);
});

test('nested contact transforms retain anisotropic rotation instead of multiplying scalar maxima', () => {
  const parent = descendContact(CONTACT_IDENTITY, contactTransform(0, 0.5, 2))!;
  const leaf = descendContact(parent, contactTransform(45, 2, 0.5))!;
  // Invert D(.5,2) R(45) D(2,.5) independently: columns (.5√2,-2√2), (√2/8,√2/2).
  expect(leaf.a).toBeCloseTo(Math.SQRT1_2);
  expect(leaf.b).toBeCloseTo(-2 * Math.SQRT2);
  expect(leaf.c).toBeCloseTo(Math.SQRT2 / 8);
  expect(leaf.d).toBeCloseTo(Math.SQRT1_2);
  expect(descendContact(parent, contactTransform(0, 0))).toBeNull();
});
