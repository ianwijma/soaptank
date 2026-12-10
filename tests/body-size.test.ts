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
import { displayPixel, displayRotation } from '../src/game/core/display-values';
import { bodyCells, bodySize, type SizedPart } from '../src/game/simulation/body-size';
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
  expect(TANKS).toHaveLength(81);
  // The boss keeps its hand-set class 6; its build calculates to tier 8 (decision 49).
  const wrong = TANKS.filter(
    (t) => !BOSSES.includes(t) && classFromPixelCount(bodySize(t.parts)) !== t.classId,
  );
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

// The cell-by-cell loop bodySize used before the scanline, kept here as the reference. It also
// gives each part's own cells, from which the effective bubble count follows cell by cell.
const RADIANS = 0.017453292519943295;
function referenceSinCos(degrees: number) {
  const quarter = Math.round(degrees / 90),
    x = (degrees - quarter * 90) * RADIANS,
    xx = x * x;
  let sin = 0,
    cos = 0;
  for (let n = 17; n >= 3; n -= 2) sin = (sin + 1) * (-xx / (n * (n - 1)));
  sin = (sin + 1) * x;
  for (let n = 16; n >= 2; n -= 2) cos = (cos + 1) * (-xx / (n * (n - 1)));
  cos = cos + 1;
  return [
    { sin, cos },
    { sin: cos, cos: -sin },
    { sin: -sin, cos: -cos },
    { sin: -cos, cos: sin },
  ][((quarter % 4) + 4) % 4];
}
function referenceCells(parts: readonly SizedPart[]) {
  const table = circles as Record<string, { x: number; y: number; r: number }[]>;
  const own = parts.map((part) => {
    const cells = new Set<string>();
    const { sin, cos } = referenceSinCos(displayRotation(part.rotation));
    for (const circle of table[part.type] ?? []) {
      const x = displayPixel(part.x) + (circle.x * cos - circle.y * sin) * part.scale,
        y = displayPixel(part.y) + (circle.x * sin + circle.y * cos) * part.scale,
        r = circle.r * part.scale + 0.6;
      for (let row = Math.ceil(y - r - 0.5); row <= Math.floor(y + r - 0.5); row++)
        for (let column = Math.ceil(x - r - 0.5); column <= Math.floor(x + r - 0.5); column++) {
          const dx = column + 0.5 - x,
            dy = row + 0.5 - y;
          if (dx * dx + dy * dy <= r * r) cells.add(`${column},${row}`);
        }
    }
    return cells;
  });
  // Ownership, bubble by bubble: a cell belongs to its largest covering bubbles (most own cells),
  // shared equally among them; a bubble's share is what it owns over its own cell count.
  const largest = new Map<string, number>(),
    owners = new Map<string, number>();
  for (const cells of own)
    for (const cell of cells) {
      const size = largest.get(cell) ?? 0;
      if (cells.size > size) {
        largest.set(cell, cells.size);
        owners.set(cell, 1);
      } else if (cells.size === size) owners.set(cell, owners.get(cell)! + 1);
    }
  let effective = 0;
  for (const cells of own) {
    let owned = 0;
    for (const cell of cells) if (largest.get(cell) === cells.size) owned += 1 / owners.get(cell)!;
    // A bubble under 52 cells (FULL_BUBBLE_CELLS, written out here on purpose) counts in proportion.
    if (cells.size) effective += owned / Math.max(cells.size, 52);
  }
  return { covered: largest.size, effective };
}

test('dots that cover the cells of one small bubble count like that bubble, not once each', () => {
  const base: SizedPart = { type: 1005, x: 0, y: 0, rotation: 0, scale: 3 };
  const rim: SizedPart = { type: 1001, x: 104.5, y: 0.5, rotation: 0, scale: 0.4 };
  const alone = bodyCells([base]);
  const withRim = bodyCells([base, rim]);
  // The rim bubble is under 52 cells, so it adds less than one bubble.
  const added = withRim.covered - alone.covered;
  expect(added).toBeGreaterThan(0);
  expect(withRim.effectiveBubbles - alone.effectiveBubbles).toBeLessThan(1);
  // One dot on every cell the rim bubble covered: the same footprint, in dozens of parts.
  const dots: SizedPart[] = [];
  for (let column = 90; column <= 120; column++)
    for (let row = -15; row <= 15; row++) {
      const dot: SizedPart = {
        type: 1001,
        x: column + 0.5,
        y: row + 0.5,
        rotation: 0,
        scale: 0.01,
      };
      const one = bodyCells([dot]).covered;
      if (one === 1 && bodyCells([base, rim, dot]).covered === withRim.covered) dots.push(dot);
    }
  const dotted = bodyCells([base, ...dots]);
  expect(dots.length).toBeGreaterThan(20);
  expect(dotted.covered).toBeLessThanOrEqual(withRim.covered);
  expect(dotted.effectiveBubbles).toBeLessThanOrEqual(withRim.effectiveBubbles + 1e-9);
  // Four single-cell dots outside a bare base add four cells, not four bubbles.
  const four = [0, 1, 2, 3].map((i): SizedPart => ({
    type: 1001,
    x: 300.5 + 10 * i,
    y: 0.5,
    rotation: 0,
    scale: 0.01,
  }));
  expect(bodyCells([base, ...four]).effectiveBubbles - alone.effectiveBubbles).toBeLessThan(0.1);
});

/** Seeded random builds: rotations, scales and overlaps, body parts and a few weapons. */
function randomBuilds(count: number) {
  let seed = 12345;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const types = [...Object.keys(circles).map(Number), 2001, 4015];
  return Array.from({ length: count }, () => {
    const spread = random() * 150;
    return Array.from({ length: 1 + Math.floor(random() * 25) }, () =>
      part(
        types[Math.floor(random() * types.length)],
        (random() - 0.5) * spread,
        (random() - 0.5) * spread,
        (random() - 0.5) * 720,
        0.01 + random() * 2.99,
      ),
    );
  });
}

test('a cell center exactly on a circle’s edge is covered', () => {
  // Radius 7 * 0.1285714285714286 + 0.6 = 1.5 around (0, 0.5): the cell centers (±1.5, 0.5) lie
  // exactly 1.5 away, so 2 of the 8 cells are tangent.
  const tangent = [part(1001, 0, 0.5, 0, 0.1285714285714286)];
  expect(bodySize(tangent)).toBe(8);
  expect(referenceCells(tangent).covered).toBe(8);
});

// The cell-by-cell reference is slow on purpose: about 3.3 s locally and just over Bun's default
// 5 s limit on a slow CI runner, so this test has its own limit.
test('the scanline gives exactly the sizes of the cell-by-cell loop', () => {
  const builds = [...TANKS.map((t) => t.parts), ...randomBuilds(300)];
  for (const parts of builds) {
    const reference = referenceCells(parts);
    const cells = bodyCells(parts);
    expect(cells.covered).toBe(reference.covered);
    expect(bodySize(parts)).toBe(reference.covered);
    // The reference adds the cells in a different order, so only the last bits may differ.
    expect(Math.abs(cells.effectiveBubbles - reference.effective)).toBeLessThan(1e-9);
  }
}, 30_000);

test('a covered cell belongs to its largest bubble; ties share it', () => {
  const big = part(1005),
    small = part(1201, 3, -2, 0, 0.5);
  expect(bodyCells([big]).effectiveBubbles).toBe(1);
  // n identical parts on one spot are exactly one bubble, without rounding.
  for (const n of [2, 3, 7, 100]) expect(bodyCells(Array(n).fill(small)).effectiveBubbles).toBe(1);
  // Parts that do not touch count fully.
  expect(bodyCells([part(1001, -50), part(1001, 50)]).effectiveBubbles).toBe(2);
  // A small part inside a big one owns nothing and adds exactly nothing; so do smaller ones
  // hidden inside it in turn, and a medium one with smalls hidden under it.
  expect(bodyCells([big, small])).toEqual(bodyCells([big]));
  expect(bodyCells([big, part(1003, 0, 0, 0, 0.7), small, small, part(1001, -3, 4)])).toEqual(
    bodyCells([big]),
  );
  // A small part half outside a big one adds about a half.
  const half = bodyCells([part(1003), part(1001, 22.5)]).effectiveBubbles;
  expect(half).toBeGreaterThan(1.4);
  expect(half).toBeLessThan(1.6);
  // Two equal parts share their overlap: together they count as the area over one's own.
  const pair = bodyCells([part(1003), part(1003, 15)]);
  expect(pair.effectiveBubbles).toBe(pair.covered / bodySize([part(1003)]));
  // A part with several circles is one bubble.
  expect(bodyCells([part(1502, 0, 0, 30)]).effectiveBubbles).toBe(1);
  // Weapons have no circles and add nothing.
  expect(bodyCells([big, part(2001), part(4015)]).effectiveBubbles).toBe(1);
  expect(bodyCells([])).toEqual({ covered: 0, effectiveBubbles: 0 });
});

test('adding a bubble that covers no new cell never raises the effective count', () => {
  let seed = 777;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const types = Object.keys(circles).map(Number);
  let hidden = 0,
    lowered = 0;
  for (let b = 0; b < 150; b++) {
    const spread = random() * 120;
    const parts = Array.from({ length: 1 + Math.floor(random() * 12) }, () =>
      part(
        types[Math.floor(random() * types.length)],
        (random() - 0.5) * spread,
        (random() - 0.5) * spread,
        (random() - 0.5) * 720,
        0.05 + random() * 2.5,
      ),
    );
    const before = bodyCells(parts);
    for (let k = 0; k < 15; k++) {
      const host = parts[Math.floor(random() * parts.length)];
      const after = bodyCells([
        ...parts,
        part(
          types[Math.floor(random() * types.length)],
          host.x + (random() - 0.5) * 20,
          host.y + (random() - 0.5) * 20,
          (random() - 0.5) * 720,
          0.01 + random() * host.scale,
        ),
      ]);
      if (after.covered !== before.covered) continue;
      hidden++;
      expect(after.effectiveBubbles).toBeLessThanOrEqual(before.effectiveBubbles);
      if (after.effectiveBubbles < before.effectiveBubbles) lowered++;
    }
  }
  expect(hidden).toBeGreaterThan(1000);
  // A larger hidden bubble can take cells over from smaller ones, which lowers the count.
  expect(lowered).toBeGreaterThan(0);
});

test('the effective bubble count does not depend on the part order, to the last bit', () => {
  let seed = 99;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const builds = [
    ...TANKS.map((t) => t.parts),
    ...randomBuilds(60),
    [part(1005), ...Array.from({ length: 99 }, (_, i) => part(1201, (i % 11) * 4 - 20, 0, 0, 0.5))],
    // Equal and unequal sizes overlapping, many copies per spot: ties and owners in every order.
    Array.from({ length: 120 }, (_, i) =>
      part([1001, 1002, 1003][i % 3], (i % 5) * 9, Math.floor(i / 40) * 7, 0, 1 + (i % 2) / 100),
    ),
  ];
  for (const parts of builds) {
    const expected = bodyCells(parts);
    for (let round = 0; round < 3; round++) {
      const shuffled = [...parts];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      expect(bodyCells(shuffled)).toEqual(expected);
    }
  }
});

test('the largest valid build is scanned quickly', () => {
  // 400 huge base bubbles at the largest scale, spread over the whole editor area. The old cell
  // loop took seconds for half of them and kept millions of keys.
  const parts = Array.from({ length: 400 }, (_, i) =>
    part(1005, (i % 20) * 200 - 2000, Math.floor(i / 20) * 200 - 2000, 0, 3),
  );
  const start = performance.now();
  const cells = bodyCells(parts);
  expect(performance.now() - start).toBeLessThan(1500);
  expect(cells.covered).toBe(400 * bodySize([part(1005, 0, 0, 0, 3)]));
  expect(cells.effectiveBubbles).toBe(400);
});
