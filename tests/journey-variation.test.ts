import { expect, test } from 'bun:test';
import {
  journeySeed,
  makeVariation,
  mulberry32,
  variationFor,
} from '../src/game/render/photoreal/journey-variation';

test('the generator gives the same sequence for the same seed and others for other seeds', () => {
  const a = mulberry32(12345),
    b = mulberry32(12345),
    c = mulberry32(12346);
  const first = [a(), a(), a()];
  expect([b(), b(), b()]).toEqual(first);
  expect([c(), c(), c()]).not.toEqual(first);
  for (const x of first) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(1);
  }
});

test('the seed is a hash of where the crossing went and the frame it began on', () => {
  const base = { fromCol: 3, fromRow: -2, toCol: 4, toRow: -2, jumpFrame: 468 };
  expect(journeySeed(base)).toBe(journeySeed({ ...base }));
  for (const change of [
    { fromCol: 4 },
    { fromRow: -1 },
    { toCol: 5 },
    { toRow: -3 },
    { jumpFrame: 469 },
  ])
    expect(journeySeed({ ...base, ...change })).not.toBe(journeySeed(base));
});

test('the same seed gives the same variation, another jump frame another one', () => {
  const base = { fromCol: 0, fromRow: 0, toCol: 1, toRow: 0, jumpFrame: 468 };
  expect(variationFor(base)).toEqual(variationFor({ ...base }));
  expect(variationFor({ ...base, jumpFrame: 469 })).not.toEqual(variationFor(base));
});

test('every value stays in the lab ranges over many seeds', () => {
  const seen = { neck: [1, 0], k: [1e9, 0], nTiny: [99, 0], leftN: [99, 0] };
  for (let seed = 1; seed <= 400; seed++) {
    const v = makeVariation(seed * 7919);
    expect(v.neck).toBeGreaterThanOrEqual(0);
    expect(v.neck).toBeLessThanOrEqual(1);
    expect(v.lively).toBeGreaterThanOrEqual(0);
    expect(v.lively).toBeLessThanOrEqual(1);
    expect(v.k).toBeGreaterThanOrEqual(130);
    expect(v.k).toBeLessThanOrEqual(420);
    expect(Math.abs(v.lean)).toBeLessThanOrEqual(1);
    expect(v.nTiny).toBeGreaterThanOrEqual(3);
    expect(v.nTiny).toBeLessThanOrEqual(25);
    expect(v.nChain).toBeGreaterThanOrEqual(3);
    expect(v.nChain).toBeLessThanOrEqual(7);
    expect(Math.abs(v.spin)).toBeLessThanOrEqual(0.5);
    expect(v.dent).toBeGreaterThanOrEqual(40);
    expect(v.dent).toBeLessThanOrEqual(120);
    expect(v.leftN).toBeGreaterThanOrEqual(0);
    expect(v.leftN).toBeLessThanOrEqual(12);
    expect(v.aRip).toBeGreaterThanOrEqual(14);
    expect(v.aRip).toBeLessThanOrEqual(58);
    expect(v.rMin).toBeGreaterThanOrEqual(3);
    expect(v.rMax).toBeLessThanOrEqual(22);
    expect(v.aMix).toHaveLength(4);
    expect(['string', 'cluster', 'spray', 'big + satellites']).toContain(v.pattern);
    seen.neck = [Math.min(seen.neck[0]!, v.neck), Math.max(seen.neck[1]!, v.neck)];
    seen.nTiny = [Math.min(seen.nTiny[0]!, v.nTiny), Math.max(seen.nTiny[1]!, v.nTiny)];
    seen.leftN = [Math.min(seen.leftN[0]!, v.leftN), Math.max(seen.leftN[1]!, v.leftN)];
  }
  // The seeds really spread over the ranges.
  expect(seen.neck[0]!).toBeLessThan(0.1);
  expect(seen.neck[1]!).toBeGreaterThan(0.9);
  expect(seen.nTiny).toEqual([3, 25]);
  expect(seen.leftN).toEqual([0, 12]);
});
