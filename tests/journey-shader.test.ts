import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { countUniformVectors } from '../src/game/render/photoreal/film-shader-source';
import {
  JOURNEY_COST,
  JOURNEY_FRAGMENT,
  JOURNEY_VERTEX,
  TINY_FRAGMENT,
  TINY_VERTEX,
} from '../src/game/render/photoreal/journey-shader-source';

test('the journey shaders stay far under the 224 fragment uniform vectors WebGL2 promises (iPhone)', () => {
  expect(countUniformVectors(JOURNEY_FRAGMENT)).toBeLessThan(40);
  expect(countUniformVectors(JOURNEY_VERTEX)).toBeLessThan(16);
  expect(countUniformVectors(TINY_FRAGMENT)).toBeLessThan(8);
  expect(countUniformVectors(TINY_VERTEX)).toBeLessThan(16);
});

test('the shaders are GLSL ES 3.00 and read the strip at most twice, the reef twice, inside the bubble', () => {
  for (const source of [JOURNEY_VERTEX, JOURNEY_FRAGMENT, TINY_VERTEX, TINY_FRAGMENT])
    expect(source.startsWith('#version 300 es')).toBe(true);
  const reads = (JOURNEY_FRAGMENT.match(/textureLod\(/g) ?? []).length;
  expect(reads).toBe(JOURNEY_COST.readsInside);
  expect((JOURNEY_FRAGMENT.match(/textureLod\(uStrip/g) ?? []).length).toBe(
    JOURNEY_COST.readsOutside,
  );
  // The gradient comes from the screen derivatives, not from evaluating the shape again.
  expect(JOURNEY_FRAGMENT).toContain('dFdx(s)');
  expect(JOURNEY_FRAGMENT.match(/blobD\(p,/g)?.length).toBe(3);
});

test('no journey module reads a wall clock: steps and the draw alpha are the only time', () => {
  for (const file of [
    'journey-state.ts',
    'journey-track.ts',
    'journey-variation.ts',
    'journey-film.ts',
    'journey-shader-source.ts',
  ]) {
    const source = readFileSync(`src/game/render/photoreal/${file}`, 'utf8');
    expect(source).not.toMatch(/performance\.now|Date\.now|new Date|renderTimeMs|setTimeout/);
    expect(source).not.toMatch(/Math\.random/);
  }
});
