import { expect, test } from 'bun:test';
import { BUILT_IN_MIN_HIT } from '../src/game/core/tank-build';
import { decodeBuildCode, MAX_CODE_LENGTH } from '../src/game/core/tank-code-v2';
import { buildPointsCap, TIERS } from '../src/game/core/tiers';
import { costs } from '../src/game/data/catalog';
import { classFromPixelCount } from '../src/game/simulation/designer';
import { bodyCells } from '../src/game/simulation/body-size';
import { fitBubbles } from '../tools/tank-design/lib/fit-bubbles';
import type { Mask } from '../tools/tank-design/lib/mask';
import { overlapOfParts } from '../tools/tank-design/lib/overlap';

/** A filled ellipse, taller than wide: 120 wide, 240 tall (its "up" is the long side). */
function ellipse(width = 120, height = 240): Mask {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dx = (x + 0.5 - width / 2) / (width / 2),
        dy = (y + 0.5 - height / 2) / (height / 2);
      if (dx * dx + dy * dy <= 1) data[y * width + x] = 1;
    }
  return { width, height, data };
}

const body = <T extends { type: number }>(parts: T[]): T[] => parts.filter((p) => p.type < 2000);

test('a tier 7 fit lands in tier 7, inside the BP cap, the ring and the code limit', () => {
  const fit = fitBubbles(ellipse(), { tier: 7, mirror: 'y' });
  const cells = bodyCells(fit.parts).covered;
  expect(classFromPixelCount(cells)).toBe(7);
  expect(fit.tier).toBe(7);
  expect(cells).toBe(fit.bodyCells);
  expect(cells).toBeGreaterThan(TIERS[5].maxBodyPixels!);
  expect(cells).toBeLessThanOrEqual(TIERS[6].maxBodyPixels!);
  expect(costs(fit.parts).bp).toBe(fit.bp);
  expect(fit.bp).toBeLessThanOrEqual(buildPointsCap(7));
  expect(fit.extent).toBeLessThanOrEqual(TIERS[6].ring);
  expect(fit.parts.every((p) => p.scale > 0 && p.scale <= 3)).toBe(true);
  expect(fit.code.length).toBeLessThanOrEqual(MAX_CODE_LENGTH);
  expect(decodeBuildCode(fit.code, BUILT_IN_MIN_HIT).parts).toHaveLength(fit.parts.length);
  expect(fit.score.iou).toBeGreaterThan(0.9);
  expect(fit.notes.filter((n) => n.startsWith('Tier '))).toEqual([]);
});

test('a tier 8 fit is above the tier 7 body size, within its larger cap and ring', () => {
  const fit = fitBubbles(ellipse(), { tier: 8, mirror: 'y' });
  expect(classFromPixelCount(bodyCells(fit.parts).covered)).toBe(8);
  expect(fit.bp).toBeLessThanOrEqual(buildPointsCap(8));
  expect(fit.extent).toBeLessThanOrEqual(TIERS[7].ring);
  expect(fit.score.iou).toBeGreaterThan(0.9);
});

test('the BP budget and the weapon reserve are honoured', () => {
  const small = fitBubbles(ellipse(), { tier: 7, mirror: 'y', bpBudget: 12 });
  expect(small.bp).toBeLessThanOrEqual(12);
  expect(small.parts.length).toBeLessThanOrEqual(12);
  const reserved = fitBubbles(ellipse(), { tier: 7, mirror: 'y', reserveBp: 140 });
  expect(reserved.bpBudget).toBe(10);
  expect(reserved.bp).toBeLessThanOrEqual(10);
  const capped = fitBubbles(ellipse(), { tier: 7, mirror: 'y', maxBodyParts: 8 });
  expect(capped.parts.length).toBeLessThanOrEqual(8);
});

test('mirror y: every part has a twin at the opposite y, or sits on the axis', () => {
  const fit = fitBubbles(ellipse(), { tier: 7, mirror: 'y' });
  const byKey = new Map(fit.parts.map((p) => [p.key, p]));
  for (const p of body(fit.parts)) {
    if (p.twin === '') expect(p.y).toBe(0);
    else {
      const twin = byKey.get(p.twin)!;
      expect(twin.twin).toBe(p.key);
      expect(twin.type).toBe(p.type);
      expect(twin.scale).toBe(p.scale);
      expect(twin.x).toBe(p.x);
      expect(twin.y).toBeCloseTo(-p.y, 2);
    }
  }
  const sum = fit.parts.reduce((s, p) => s + p.y * p.scale ** 2, 0);
  expect(Math.abs(sum)).toBeLessThan(1);
});

test('without mirror a symmetric shape needs no twins', () => {
  const fit = fitBubbles(ellipse(), { tier: 7, mirror: 'none' });
  expect(fit.parts.every((p) => p.twin === '')).toBe(true);
  expect(fit.score.iou).toBeGreaterThan(0.9);
});

test("orientation: the picture's up becomes the tank's forward (+x); right keeps the picture", () => {
  const tall = fitBubbles(ellipse(), { tier: 7, orient: 'up' });
  const reach = (f: typeof tall) => {
    const xs = f.parts.map((p) => p.x),
      ys = f.parts.map((p) => p.y);
    return { x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys) };
  };
  expect(reach(tall).x).toBeGreaterThan(reach(tall).y * 1.5);
  const kept = fitBubbles(ellipse(), { tier: 7, orient: 'right' });
  expect(reach(kept).y).toBeGreaterThan(reach(kept).x * 1.5);
});

test('an arrow pointing up ends up pointing along +x', () => {
  // A wedge: wide at the bottom of the picture, a point at the top.
  const w = 160,
    h = 200;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (Math.abs(x + 0.5 - w / 2) <= (y / h) * (w / 2)) data[y * w + x] = 1;
  const fit = fitBubbles({ width: w, height: h, data }, { tier: 7, mirror: 'y' });
  const front = fit.parts.filter((p) => p.x > 0),
    back = fit.parts.filter((p) => p.x < 0);
  const spread = (ps: typeof front) => Math.max(...ps.map((p) => Math.abs(p.y)));
  expect(spread(back)).toBeGreaterThan(spread(front));
});

test('weapon spots stay free of bubble centres', () => {
  const spot = { x: 60, y: 0, r: 20 };
  const fit = fitBubbles(ellipse(), { tier: 7, mirror: 'y', reserve: [spot] });
  for (const p of fit.parts)
    expect(Math.hypot(p.x - spot.x, p.y - spot.y)).toBeGreaterThanOrEqual(spot.r - 1);
});

test('the colour palette changes families only, not the layout', () => {
  const plain = fitBubbles(ellipse(), { tier: 7, mirror: 'y' });
  const coloured = fitBubbles(ellipse(), {
    tier: 7,
    mirror: 'y',
    palette: { core: 'dark', outline: 'light' },
  });
  expect(coloured.parts.map((p) => [p.x, p.y, p.scale])).toEqual(
    plain.parts.map((p) => [p.x, p.y, p.scale]),
  );
  const families = new Set(coloured.parts.map((p) => Math.floor(p.type / 100)));
  expect([...families].every((f) => f === 11 || f === 12)).toBe(true);
  expect(families.size).toBe(2);
  expect(plain.parts.every((p) => Math.floor(p.type / 100) === 10)).toBe(true);
});

test('the fit is deterministic', () => {
  const a = fitBubbles(ellipse(), { tier: 7, mirror: 'y' });
  const b = fitBubbles(ellipse(), { tier: 7, mirror: 'y' });
  expect(a.code).toBe(b.code);
});

test('a slender shape is grown, with a note, to reach the tier', () => {
  const bar: Mask = { width: 20, height: 400, data: new Uint8Array(20 * 400).fill(1) };
  const fit = fitBubbles(bar, { tier: 7, mirror: 'y' });
  expect(fit.tier).toBe(7);
  expect(fit.thickenPx).toBeGreaterThan(0);
  expect(fit.notes.some((n) => n.includes('Grew the shape'))).toBe(true);
  const stuck = fitBubbles(bar, { tier: 7, mirror: 'y', autoThicken: false });
  expect(stuck.tier).toBeLessThan(7);
  expect(stuck.notes.some((n) => n.includes(`reached, not 7`))).toBe(true);
});

test('overlap is 1 - union / sum, and maxOverlap gives fewer, less overlapping parts', () => {
  const plain = fitBubbles(ellipse(), { tier: 7, mirror: 'y' });
  // Alone, maxOverlap packs more small bubbles to fill the gaps; with noOutline it has fewer parts.
  const lean = fitBubbles(ellipse(), { tier: 7, mirror: 'y', maxOverlap: 0.1, noOutline: true });
  expect(plain.overlap).toBeGreaterThan(0.5);
  expect(lean.overlap).toBeLessThanOrEqual(0.12);
  expect(lean.parts.length).toBeLessThan(plain.parts.length);
  expect(lean.tier).toBe(7);
  expect(lean.score.iou).toBeGreaterThan(0.9);
  // The facts measure the same thing on their own raster.
  expect(Math.abs(overlapOfParts(lean.parts) - lean.overlap)).toBeLessThan(0.03);
});

test('minRadius, noOutline and maxParts limit the parts', () => {
  const plain = fitBubbles(ellipse(), { tier: 7, mirror: 'y' });
  const noOutline = fitBubbles(ellipse(), { tier: 7, mirror: 'y', noOutline: true });
  expect(noOutline.parts.length).toBeLessThan(plain.parts.length);
  const big = fitBubbles(ellipse(), { tier: 7, mirror: 'y', minRadius: 20, noOutline: true });
  expect(Math.min(...big.parts.map((p) => p.radius * p.scale))).toBeGreaterThanOrEqual(19);
  const few = fitBubbles(ellipse(), { tier: 7, mirror: 'y', maxParts: 20 });
  expect(few.parts.length).toBeLessThanOrEqual(20);
});
