import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FxRecord } from '../src/game/core/types';
import { FX_BUFFER_CAP, FX_STEP_CAP, World, emptyInput } from '../src/game/simulation/world';

const record = (x: number): FxRecord => ({
  kind: 'hit',
  x,
  y: 0,
  field: '0,0',
  tankId: 1,
  part: null,
  angle: 0,
  size: 0,
});
const newWorld = () => new World([], [], 1);

test('a disabled world never calls the factory and records nothing', () => {
  const world = newWorld();
  expect(world.fxEnabled).toBe(false);
  let calls = 0;
  world.emitFx(() => {
    calls++;
    return record(0);
  });
  expect(calls).toBe(0);
  expect(world.drainFx()).toEqual([]);
});

test('one step takes at most FX_STEP_CAP records, and the next step takes more', () => {
  const world = newWorld();
  world.fxEnabled = true;
  for (let i = 0; i < FX_STEP_CAP + 1; i++) world.emitFx(() => record(i));
  const first = world.drainFx();
  expect(first.length).toBe(FX_STEP_CAP);
  expect(first[FX_STEP_CAP - 1].x).toBe(FX_STEP_CAP - 1);
  world.step(emptyInput());
  world.drainFx();
  world.emitFx(() => record(99));
  expect(world.drainFx().map((r) => r.x)).toEqual([99]);
});

test('the buffer drops the oldest records past FX_BUFFER_CAP', () => {
  const world = newWorld();
  world.fxEnabled = true;
  const steps = Math.ceil(FX_BUFFER_CAP / FX_STEP_CAP) + 2;
  let n = 0;
  for (let s = 0; s < steps; s++) {
    world.step(emptyInput());
    for (let i = 0; i < FX_STEP_CAP; i++) {
      const x = n++;
      world.emitFx(() => record(x));
    }
  }
  const kept = world.drainFx();
  expect(kept.length).toBe(FX_BUFFER_CAP);
  expect(kept[kept.length - 1].x).toBe(n - 1);
  expect(kept[0].x).toBe(n - FX_BUFFER_CAP);
  expect(world.drainFx()).toEqual([]);
});

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(path));
    else if (entry.name.endsWith('.ts')) out.push(path);
  }
  return out;
}

test('only world.ts reads the FX buffer, and the sim never imports the renderer', () => {
  const root = join(import.meta.dir, '..', 'src', 'game');
  for (const dir of ['simulation', 'core']) {
    for (const path of sources(join(root, dir))) {
      const text = readFileSync(path, 'utf8');
      if (!path.endsWith(join('simulation', 'world.ts')))
        expect(`${path}: ${/\.fx\b|drainFx/.test(text)}`).toBe(`${path}: false`);
      expect(`${path}: ${/from\s+['"][^'"]*\/render\//.test(text)}`).toBe(`${path}: false`);
    }
  }
});
