import { expect, test } from 'bun:test';
import bodyCircles from '../src/game/data/body-circles.json';
import { armLength, expandLimbs } from '../tools/tank-design/lib/limbs';
import { tankFrames, tankStripSvg } from '../tools/tank-design/lib/render-svg';
import { tankFacts, twinProblems } from '../tools/tank-design/lib/tank-facts';
import { designCode, designFromCode, loadTank } from '../tools/tank-design/lib/tank-load';

test('the arm lengths come from the art: tip circle centre at -x', () => {
  expect(armLength(1503)).toBeCloseTo(41.8, 5);
  expect(armLength(1504)).toBeCloseTo(45.55, 5);
  expect(armLength(1501)).toBeCloseTo(13.1, 5);
});

test('a tentacle along +x lies on the line, base to tip, turned 180 degrees', () => {
  const parts = expandLimbs([
    {
      key: 'arm',
      kind: 'tentacle',
      path: [
        [0, 0],
        [200, 0],
      ],
    },
  ]);
  expect(parts.length).toBeGreaterThanOrEqual(4);
  parts.forEach((p, i) => {
    expect(p.key).toBe(`arm-${i}`);
    expect(p.type).toBe(1503);
    expect(p.y).toBe(0);
    expect(p.rotation).toBe(180);
    expect(p.x).toBeCloseTo(i * 41.8, 1);
  });
  // The last part starts inside the path.
  expect(parts[parts.length - 1].x).toBeLessThan(200);
});

test('a path toward -x needs no rotation; a diagonal one rotates with its direction', () => {
  const back = expandLimbs([
    {
      kind: 'smooth-tentacle',
      path: [
        [0, 0],
        [-100, 0],
      ],
    },
  ]);
  expect(back.every((p) => p.rotation === 0 && p.type === 1504)).toBe(true);
  const up = expandLimbs([
    {
      kind: 'tentacle',
      path: [
        [0, 0],
        [0, 100],
      ],
    },
  ]);
  // direction +y is 90 degrees; the art points -x, so the part turns 270 = -90
  expect(up[0].rotation).toBe(-90);
  expect(up[1].y).toBeCloseTo(41.8, 1);
});

test('a tentacle tapers its scale and spaces parts by their own length', () => {
  const parts = expandLimbs([
    {
      kind: 'tentacle',
      path: [
        [0, 0],
        [300, 0],
      ],
      scale: [1, 0.5],
    },
  ]);
  expect(parts[0].scale).toBe(1);
  expect(parts[parts.length - 1].scale).toBeLessThan(0.8);
  for (let i = 1; i < parts.length; i++)
    expect(parts[i].x - parts[i - 1].x).toBeCloseTo(41.8 * parts[i - 1].scale, 1);
});

test('a bubble chain tapers r0 to r1 with neighbours just touching', () => {
  const parts = expandLimbs([
    {
      kind: 'bubbles',
      type: 1002,
      path: [
        [0, 0],
        [200, 0],
      ],
      radius: [20, 5],
    },
  ]);
  const c = (bodyCircles as Record<string, { x: number; y: number; r: number }[]>)[1002][0];
  const circles = parts.map((p) => ({
    x: p.x + c.x * p.scale,
    y: p.y + c.y * p.scale,
    r: c.r * p.scale,
  }));
  expect(circles[0].r).toBeCloseTo(20, 1);
  expect(circles[circles.length - 1].r).toBeLessThan(8);
  for (let i = 1; i < circles.length; i++) {
    const d = Math.hypot(circles[i].x - circles[i - 1].x, circles[i].y - circles[i - 1].y);
    expect(Math.abs(d - (circles[i].r + circles[i - 1].r))).toBeLessThan(0.6);
  }
  const gapped = expandLimbs([
    {
      kind: 'bubbles',
      path: [
        [0, 0],
        [200, 0],
      ],
      radius: [10, 10],
      gap: 6,
    },
  ]);
  expect(gapped[1].x - gapped[0].x).toBeCloseTo(26, 0);
});

test('a wiggle limb uses part 1501; a bad kind or path throws', () => {
  const w = expandLimbs([
    {
      kind: 'wiggle',
      path: [
        [0, 0],
        [50, 0],
      ],
    },
  ]);
  expect(w.every((p) => p.type === 1501)).toBe(true);
  expect(() =>
    expandLimbs([
      {
        kind: 'nope' as never,
        path: [
          [0, 0],
          [1, 0],
        ],
      },
    ]),
  ).toThrow();
  expect(() => expandLimbs([{ kind: 'tentacle', path: [[0, 0]] }])).toThrow();
});

const limbTank = {
  name: 'Limbs',
  parts: [{ type: 1003 }, { type: 2001, x: 30 }],
  limbs: [
    {
      key: 'tail',
      kind: 'smooth-tentacle',
      path: [
        [-12, 10],
        [-60, 30],
        [-120, 40],
      ],
      mirror: true,
    },
    {
      key: 'horn',
      kind: 'bubbles',
      path: [
        [0, 0],
        [60, 0],
      ],
      radius: [8, 4],
    },
  ],
};

test('a tank JSON with limbs expands to keyed parts with valid mirror twins', () => {
  const { design } = loadTank(limbTank);
  const tail = design.parts.filter((p) => p.key.startsWith('tail-'));
  const mirrors = tail.filter((p) => p.key.endsWith('-mirror'));
  expect(mirrors.length).toBe(tail.length / 2);
  for (const m of mirrors) {
    const own = design.parts.find((p) => p.key === m.twin)!;
    expect(own.twin).toBe(m.key);
    expect(m.x).toBe(own.x);
    expect(m.y).toBe(-own.y);
    expect(m.rotation).toBe(own.rotation === 0 ? 0 : -own.rotation);
  }
  expect(twinProblems(design.parts)).toEqual([]);
  expect(design.parts.some((p) => p.key.startsWith('horn-'))).toBe(true);
  expect(tankFacts(design).valid).toEqual([]);
});

test('the code of a limb tank round-trips', () => {
  const { design } = loadTank(limbTank);
  const back = designFromCode(designCode(design));
  expect(back.parts).toHaveLength(design.parts.length);
  expect(designCode(back)).toBe(designCode(design));
});

test('facts: maxCentre, bodyExtent, weaponScaleRange and overlap', () => {
  const { design } = loadTank({
    parts: [
      { type: 1003, x: 0, y: 0 },
      { type: 1003, x: 40, y: 0 },
      { type: 2001, x: 100, y: -60, scale: 2 },
      { type: 2001, x: 10, y: 5, scale: 0.5 },
    ],
  });
  const facts = tankFacts(design);
  expect(facts.maxCentre).toBe(100);
  expect(facts.weaponScaleRange).toEqual([0.5, 2]);
  expect(facts.bodyExtent).toBeGreaterThan(40);
  expect(facts.bodyExtent).toBeLessThan(facts.extent + 1);
  expect(facts.overlap).toBeGreaterThan(0);
  const alone = tankFacts(loadTank({ parts: [{ type: 1003 }] }).design);
  expect(alone.overlap).toBe(0);
  expect(alone.weaponScaleRange).toBeNull();
});

test('frames are K game frames apart; the strip is N pictures wide', () => {
  const { design } = loadTank({ parts: [{ type: 1503, x: 0, y: 0 }] });
  const frames = tankFrames(design, 3, 7);
  expect(frames).toHaveLength(3);
  expect(JSON.stringify(frames[0])).not.toBe(JSON.stringify(frames[1]));
  expect(JSON.stringify(tankFrames(design, 3, 7))).toBe(JSON.stringify(frames));
  const strip = tankStripSvg(design, 3, 7, { size: 200 });
  expect(strip).toContain('width="600"');
});
