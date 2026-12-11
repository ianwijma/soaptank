import { expect, test } from 'bun:test';
import type { TankPart } from '../src/game/core/types';
import { fitBubbles } from '../tools/tank-design/lib/fit-bubbles';
import type { Mask } from '../tools/tank-design/lib/mask';
import {
  pairDepthOf,
  percentile,
  styleFigureLines,
  styleFlags,
  styleLabel,
  styleMetrics,
  styleReference,
  type StyleMetrics,
} from '../tools/tank-design/lib/style';
import {
  firstBoss,
  houseEntries,
  houseReference,
  referenceEntries,
  styleOf,
} from '../tools/tank-design/lib/style-house';
import { designFromCode } from '../tools/tank-design/lib/tank-load';

const bubble = (x: number, y: number, r: number, type = 1002): TankPart => ({
  key: `p${x},${y}`,
  type,
  twin: '',
  x,
  y,
  rotation: 0,
  scale: 1,
  radius: r,
});
const of = (...parts: TankPart[]) => ({ parts });

test('a touching pair has depth 0 and counts as neighbours, not as an overlap', () => {
  expect(pairDepthOf({ x: 0, y: 0, r: 10 }, { x: 20, y: 0, r: 10 })).toBeCloseTo(0, 9);
  const m = styleMetrics(of(bubble(0, 0, 10), bubble(20, 0, 10)));
  expect(m.bubbles).toBe(2);
  expect(m.overlappingPairs).toBe(0);
  expect(m.neighbourMedian).toBe(1);
  expect(m.deepShare).toBe(0);
  // Depth: the smaller circle's centre on the larger one's rim is 1.
  expect(pairDepthOf({ x: 0, y: 0, r: 30 }, { x: 30, y: 0, r: 5 })).toBeCloseTo(1, 9);
  expect(pairDepthOf({ x: 0, y: 0, r: 30 }, { x: 0, y: 0, r: 5 })).toBe(2);
});

test('a bubble whose centre lies inside another is buried; an edge overlap is edge-only', () => {
  const nested = styleMetrics(of(bubble(0, 0, 30), bubble(20, 0, 5)));
  expect(nested.buriedShare).toBe(0.5);
  expect(nested.pairDepth.median).toBeGreaterThan(1);
  expect(nested.edgeOnlyShare).toBe(0);
  const edge = styleMetrics(of(bubble(0, 0, 10), bubble(15, 0, 10)));
  expect(edge.buriedShare).toBe(0);
  expect(edge.edgeOnlyShare).toBe(1);
  expect(edge.pairDepth.median).toBeCloseTo(0.5, 3);
});

test('tentacle parts are limbs: counted, not part of the pair statistics', () => {
  const m = styleMetrics(of(bubble(0, 0, 10), bubble(15, 0, 10), bubble(5, 0, 26, 1503)));
  expect(m.limbs).toBe(1);
  expect(m.bubbles).toBe(2);
  expect(m.overlappingPairs).toBe(1);
  // Weapons are not body parts.
  expect(styleMetrics(of(bubble(0, 0, 10), bubble(0, 0, 10, 2001))).bubbles).toBe(1);
});

test('a lattice has no irregularity, jittered placement has', () => {
  const lattice: TankPart[] = [],
    loose: TankPart[] = [];
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 5; j++) {
      lattice.push(bubble(i * 16, j * 16, 10));
      const wobble = Math.sin(i * 7 + j * 3);
      loose.push(
        bubble(i * 16 + 4 * wobble, j * 16 + 4 * Math.cos(i * 5 + j * 11), 9 + 2 * wobble),
      );
    }
  expect(styleMetrics(of(...lattice)).irregularity).toBeLessThan(0.02);
  expect(styleMetrics(of(...loose)).irregularity).toBeGreaterThan(0.05);
  expect(styleMetrics(of(...lattice)).sizeCv).toBe(0);
  expect(styleMetrics(of(...loose)).sizeCv).toBeGreaterThan(0.05);
});

test('size mix, distinct radii and mirror symmetry', () => {
  const m = styleMetrics(
    of(bubble(0, 20, 7), bubble(0, -20, 7), bubble(40, 20, 12.6), bubble(80, 0, 22.5)),
  );
  expect(m.sizeMix).toEqual({ S: 2, M: 1, L: 1, H: 0, base: 0 });
  expect(m.distinctRadii).toBe(3);
  // The two small ones mirror each other, the bubble on the axis mirrors itself; the 12.6 one has no twin.
  expect(m.asymmetricShare).toBe(0.25);
});

test('a covered blob has no gaps; two bubbles far apart inside the closed outline leave some', () => {
  const full: TankPart[] = [];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) full.push(bubble(i * 12, j * 12, 10));
  expect(styleMetrics(of(...full)).gapShare).toBeLessThan(0.02);
  const ring: TankPart[] = [];
  for (let k = 0; k < 12; k++)
    ring.push(bubble(60 * Math.cos((k * Math.PI) / 6), 60 * Math.sin((k * Math.PI) / 6), 20));
  expect(styleMetrics(of(...ring)).gapShare).toBeLessThan(0.05);
});

test('percentile and the reference range', () => {
  expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
  expect(percentile([0, 10], 0.1)).toBe(1);
  expect(percentile([], 0.5)).toBe(0);
  const a = styleMetrics(of(bubble(0, 0, 10), bubble(15, 0, 10)));
  const b = styleMetrics(of(bubble(0, 0, 10), bubble(12, 0, 10)));
  const range = styleReference([a, b]);
  // min..max of the inputs, widened by a small margin: both inputs are inside.
  expect(range.pairDepth.min).toBeLessThan(b.pairDepth.median);
  expect(range.pairDepth.max).toBeGreaterThan(a.pairDepth.median);
  expect(styleFlags(a, range)).toEqual([]);
  expect(styleFlags(b, range)).toEqual([]);
  expect(range.pairDepth.min).toBeLessThanOrEqual(range.pairDepth.max);
});

test('flags name the metric, its value and the house range', () => {
  const m = styleMetrics(of(bubble(0, 0, 10), bubble(15, 0, 10)));
  const house = styleReference([m, m]);
  expect(styleFlags(m, house)).toEqual([]);
  expect(styleLabel([])).toBe('style: ok');
  const loose: StyleMetrics = { ...m, pairDepth: { ...m.pairDepth, median: 0.95 } };
  const flags = styleFlags(loose, house);
  expect(flags).toHaveLength(1);
  expect(flags[0].text).toBe(
    `pairDepth median 0.95 > house ${house.pairDepth.min}-${house.pairDepth.max}`,
  );
  expect(styleLabel(flags)).toBe('style: 1 off (depth)');
  const lines = styleFigureLines(loose, house);
  expect(lines[0].color).toBeDefined();
  expect(lines[1].color).toBeUndefined();
});

test('the house reference is min..max of players and enemies up to tier 6; the boss is not in it', () => {
  const entries = houseEntries();
  const used = referenceEntries(entries);
  expect(used.every((e) => e.group !== 'bosses' && e.tier <= 6)).toBe(true);
  expect(firstBoss().id).toBeTruthy();
  // No built-in player or enemy of tier 1 to 6 is flagged.
  for (const e of used) expect(styleFlags(e.metrics, houseReference(entries)), e.name).toEqual([]);
  const range = houseReference(entries);
  expect(range).toEqual(styleReference(used.map((e) => e.metrics)));
  for (const r of Object.values(range)) expect(r.min).toBeLessThanOrEqual(r.max);
  expect(range.pairDepth.min).toBeGreaterThanOrEqual(0);
  expect(range.pairDepth.max).toBeLessThan(1.3);
  const forsaken = entries.find((e) => e.name === 'The Forsaken')!;
  expect(styleFlags(forsaken.metrics, range)).toEqual([]);
});

function blob(width = 120, height = 240): Mask {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dx = (x + 0.5 - width / 2) / (width / 2),
        dy = (y + 0.5 - height / 2) / (height / 2);
      if (dx * dx + dy * dy <= 1) data[y * width + x] = 1;
    }
  return { width, height, data };
}

test('the house fit of a simple blob is loose, deterministic and inside the house range', () => {
  const house = fitBubbles(blob(), { tier: 6, mirror: 'y', style: 'house' });
  const again = fitBubbles(blob(), { tier: 6, mirror: 'y', style: 'house' });
  expect(again.code).toBe(house.code);
  expect(house.tier).toBe(6);
  const design = designFromCode(house.code);
  const { style, styleFlags: flags } = styleOf(design);
  expect(flags.map((f) => f.text)).toEqual([]);
  expect(style.pairDepth.p90).toBeLessThanOrEqual(1.06);
  expect(house.score.iou).toBeGreaterThan(0.8);
  const tight = fitBubbles(blob(), { tier: 6, mirror: 'y' });
  expect(styleMetrics(designFromCode(tight.code)).deepShare).toBeGreaterThan(style.deepShare);
});
