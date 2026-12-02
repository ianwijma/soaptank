import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SIMULATION_BOX, VISIBLE_AREA } from '../src/game/core/constants';

// The simulation box and the visible area start at the same size, but they are two separate
// numbers so one can change without the other (docs/v2-plan.md, section 5, phase 4).
const root = resolve(import.meta.dir, '..');
const directories = ['simulation', 'core', 'render', 'services'].map((name) =>
  join(root, 'src', 'game', name),
);

test.each([
  ['SIMULATION_BOX', SIMULATION_BOX],
  ['VISIBLE_AREA', VISIBLE_AREA],
])('%s is 550×450 around its centre', (_name, box) => {
  expect(box).toEqual({ width: 550, height: 450, cx: 275, cy: 225 });
  expect(Number(box.width)).toBe(2 * Number(box.cx));
  expect(Number(box.height)).toBe(2 * Number(box.cy));
});

test('the simulation box and the visible area are two distinct objects', () => {
  expect(SIMULATION_BOX).not.toBe(VISIBLE_AREA);
});

function* sourceFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(path);
    else if (/\.tsx?$/.test(entry.name)) yield path;
  }
}

test('the rules, the core, rendering and services do not use the deprecated STAGE', () => {
  const offenders = directories
    .flatMap((directory) => [...sourceFiles(directory)])
    .filter((file) => file !== join(root, 'src', 'game', 'core', 'constants.ts'))
    .filter((file) => /\bSTAGE\b/.test(readFileSync(file, 'utf8')));
  expect(offenders).toEqual([]);
});
