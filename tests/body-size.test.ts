import { expect, test } from 'bun:test';
import type { ArtClip, ClipSource } from '../src/game/core/art/art-clip';
import { buildDisplayList } from '../src/game/core/art/display-list';
import type { ArtMatrix, SpriteInfo } from '../src/game/core/art/art-types';
import { partSnapshot } from '../src/game/assets/part-snapshot';
import attachmentGeometry from '../src/game/data/attachment-geometry.json';
import circles from '../src/game/data/body-circles.json';
import { AVATARS, BOSSES, ENEMIES, PARTS } from '../src/game/data/catalog';
import partLeaves from '../src/game/data/part-leaves.json';
import partTimelines from '../src/game/data/part-timelines.json';
import { bodySize } from '../src/game/simulation/body-size';
import { classFromPixelCount } from '../src/game/simulation/designer';

const TANKS = [...AVATARS, ...ENEMIES, ...BOSSES];

const sprites = new Map(
  [...partTimelines.sprites, ...attachmentGeometry.sprites].map((s) => [s.id, s as SpriteInfo]),
);
const source: ClipSource = {
  spriteInfo: (id) => sprites.get(id),
  displayList: (id, frame) => (sprites.has(id) ? buildDisplayList(sprites.get(id)!, frame) : []),
};
const leaves = partLeaves as Record<
  number,
  { circles: { x: number; y: number; rx: number; ry: number; lineWidth: number }[] }
>;

/** The circles the drawn class pose paints, in part-local units. */
function walk(clip: ArtClip, m: ArtMatrix): { x: number; y: number; r: number }[] {
  const leaf = leaves[clip.id];
  if (leaf) {
    const scale = Math.hypot(m.a, m.b);
    // The table can only hold circles: no shear, no stretching, no ellipses.
    expect(Math.hypot(m.c, m.d)).toBeCloseTo(scale, 9);
    expect(m.a * m.c + m.b * m.d).toBeCloseTo(0, 9);
    return leaf.circles.map((c) => {
      expect(c.rx).toBe(c.ry);
      return {
        x: m.a * c.x + m.c * c.y + m.tx,
        y: m.b * c.x + m.d * c.y + m.ty,
        r: (c.rx + c.lineWidth / 2) * scale,
      };
    });
  }
  return clip.placements.flatMap((p) => {
    // The table cannot express a mask.
    expect(p.clipDepth).toBeUndefined();
    const n = p.matrix;
    return walk(clip.children.get(p.depth)!.clip, {
      a: m.a * n.a + m.c * n.b,
      b: m.b * n.a + m.d * n.b,
      c: m.a * n.c + m.c * n.d,
      d: m.b * n.c + m.d * n.d,
      tx: (m.a * n.tx + m.c * n.ty) / 20 + m.tx,
      ty: (m.b * n.tx + m.d * n.ty) / 20 + m.ty,
    });
  });
}

const part = (type: number, x = 0, y = 0, rotation = 0, scale = 1) => ({
  type,
  x,
  y,
  rotation,
  scale,
});

test('the circle table equals a fresh walk of the class pose', () => {
  const table = circles as Record<string, { x: number; y: number; r: number }[]>;
  const bodies = PARTS.filter((p) => p.id < 2000);
  expect(Object.keys(table).map(Number)).toEqual(bodies.map((p) => p.id));
  for (const body of bodies) {
    const walked = walk(partSnapshot(body, source, 'class'), {
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      tx: 0,
      ty: 0,
    });
    // The table keeps six decimals.
    const rounded = walked.map((c) => ({
      x: Math.round(c.x * 1e6) / 1e6 || 0,
      y: Math.round(c.y * 1e6) / 1e6 || 0,
      r: Math.round(c.r * 1e6) / 1e6,
    }));
    expect({ id: body.id, circles: table[body.id] }).toEqual({ id: body.id, circles: rounded });
  }
});

test('every built-in tank gets its stored tier', () => {
  expect(TANKS).toHaveLength(75);
  const wrong = TANKS.filter((t) => classFromPixelCount(bodySize(t.parts)) !== t.classId);
  expect(wrong.map((t) => t.name)).toEqual([]);
});

test('sizes are exact cell counts', () => {
  const size = (id: string) => bodySize(TANKS.find((t) => t.id === id)!.parts);
  expect(size('A10000063')).toBe(1240); // Basic Tank
  expect(size('E10000021')).toBe(2406); // Tester
  expect(size('E10000047')).toBe(6074); // Loki
  expect(size('E10000031')).toBe(12255); // Stun and Kill, just under tier 4
  expect(size('E10000042')).toBe(12492); // Biomass, just into tier 4
  expect(size('A10000068')).toBe(29936); // The Forsaken, just into tier 6
  expect(size('B10000001')).toBe(100811); // Boss
  // No built-in tank uses the shaped bodies, whose circles sit away from the part's origin.
  expect([1501, 1502, 1503, 1504, 1505].map((id) => bodySize([part(id, 3, -2, 30, 0.8)]))).toEqual([
    326, 597, 375, 543, 377,
  ]);
});

test('the size does not depend on the engine or on raw coordinates', () => {
  // With Math.sin and Math.cos this part gave 1900 in Bun and 1901 in Node: one cell center
  // sits within a rounding error of a circle's edge.
  expect(bodySize([part(1502, 0, 0, -172.3, 1.4632217083663475)])).toBe(1901);
  // Positions are cut down to twips first, as the editor does: raw coordinates would give
  // 326 here and rounding to the nearest twip 327.
  expect(bodySize([part(1501, -0.49, -0.48, 30, 0.8)])).toBe(324);
});

test('only the covered area counts', () => {
  const parts = [part(1003), part(1501, 20.3, -7, 135, 0.7), part(1002, -18, 4)];
  const size = bodySize(parts);
  expect(bodySize([...parts].reverse())).toBe(size);
  expect(bodySize([...parts, part(2001, 90, 90), part(6002, -90, -90)])).toBe(size);
  expect(bodySize([...parts, ...parts])).toBe(size);
  expect(bodySize([])).toBe(0);
});
