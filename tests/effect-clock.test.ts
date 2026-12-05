import { expect, test } from 'bun:test';
import fixture from './fixtures/effect-clock.json';
import { decode, rows, unpack } from './support/effect-clock-rows.mjs';
import { RegisteredEffects } from '../src/game/simulation/registered-effects';
import { combatEffect } from '../src/game/simulation/effects';
import type { Field } from '../src/game/core/types';

const measured = rows(fixture.contract);
const roots = measured.filter((r) => r.path === '0' && r.kind === 'tree');
for (const clip of fixture.clips.roots)
  test(`${clip.key}: independent construction, registration, completion and removed clocks`, () => {
    for (const cohort of ['before', 'inside']) {
      const group = roots.filter((r) => r.label === `${cohort}:${clip.key}`);
      const at = (phase: string, tick: number) =>
        group.find((r) => r.phase === phase && r.tick === tick)!;
      expect(group.every((r) => r.className === clip.className && r.total === clip.frames)).toBe(
        true,
      );
      expect(new Set(group.map((r) => r.id)).size).toBe(1);
      expect([1, 2, 3].map((t) => at('enter', t).frame)).toEqual(
        cohort === 'before' ? [1, 2, 3] : [1, 1, 2],
      );
      expect([1, 2, 3].map((t) => at('exit', t).frame)).toEqual(
        cohort === 'before' ? [1, 2, 3] : [1, 1, 2],
      );
      expect(at('pre-register', 7).parentNull).toBe(true);
      expect(at('post-register', 7).parentTop).toBe(true);
      expect(at('post-register', 7).frame).toBe(at('pre-register', 7).frame);
      const done = group.find((r) => r.phase === 'callback')!;
      expect([done.frame, done.parentTop, done.parentNull]).toEqual([clip.frames, true, false]);
      expect(at('exit', done.tick).parentNull).toBe(true);
      expect(at('exit', 243).parentNull).toBe(true);
      expect(at('exit', 243).frame).not.toBe(done.frame);
      expect(group.every((r) => r.isPlaying === 'undefined')).toBe(true);
    }
  });

test('stopped collapse child retains identity and frame103 across parent wrap while its own child advances', () => {
  const group = measured.filter(
    (r) => r.label === 'before:collapse' && r.kind === 'retained' && r.phase === 'exit',
  );
  const stopped = group.find((r) => r.total === 103)!.id;
  const nested = group.find((r) => r.total === 14)!.id;
  const at = (id: number, tick: number) => group.find((r) => r.id === id && r.tick === tick)!;
  expect([103, 104, 120, 121, 243].map((t) => at(stopped, t).frame)).toEqual([
    103, 103, 103, 103, 103,
  ]);
  expect([103, 104, 120, 121, 243].map((t) => at(nested, t).frame)).toEqual([5, 6, 8, 9, 5]);
  expect(decode(at(stopped, 103).words).slice(0, 4)).toEqual([
    199.5, 0, 0.49993896484375, 0.4998626708984375,
  ]);
  expect(decode(at(stopped, 121).words).slice(0, 4)).toEqual([399.25, 0, 1, 1]);
});

test('transient child lookup holes and unavailable playing getters stay explicit', () => {
  const lines = unpack(fixture.contract);
  expect(lines.filter((s) => s.startsWith('EFFECT_NULL ')).length).toBe(399);
  expect(lines).toContain('EFFECT_NULL 3 enter before:explosion 0/1 tree');
  const lookup = measured.filter(
    (r) => r.label === 'before:explosion' && r.tick === 3 && r.path === '0/1',
  );
  expect(lookup.map((r) => r.phase)).toEqual(['exit']);
  expect(lookup[0].className).toBe('Shape');
  expect(measured.filter((r) => r.total > 0).every((r) => r.isPlaying === 'undefined')).toBe(true);
});

test('plain root constructors do not erase the descendant stop action', () => {
  expect(fixture.clips.roots).toHaveLength(15);
  expect(fixture.clips.roots.every((r) => r.plainConstructor)).toBe(true);
  const descendants = fixture.clips.roots.flatMap((r) => r.descendants);
  expect(descendants.filter((r) => r.frameScript).map((r) => r.symbol)).toEqual([2069]);
  expect(descendants.some((r) => r.random)).toBe(false);
});

test('production retained impact matches recorded pre-registration and removed root clocks', () => {
  const engine = new RegisteredEffects();
  const owner = {
    col: 0,
    row: 0,
    scale: 1,
    enemies: [],
    cleared: false,
    boss: false,
    tutorial: 0,
  } as Field;
  engine.createFieldLayers(owner);
  engine.register(engine.layer(owner, 'top')!);
  const clip = combatEffect(1, 'impact', {}, engine.artwork);
  let held = false;
  for (let tick = 1; tick <= 243; tick++) {
    engine.enterFrame();
    if (tick === 7) {
      const observed = roots.find(
        (r) => r.label === 'before:impact' && r.phase === 'pre-register',
      )!;
      expect(clip.frame).toBe(observed.frame);
      engine.create(clip, 'top', owner);
    }
    if (tick >= 7) engine.poll();
    // Removal releases the clock; hold it explicitly to compare the removed timeline.
    if (tick >= 7 && !held && !engine.parent(clip)) {
      expect(engine.artwork.clockCount).toBe(0);
      engine.artwork.retain(clip);
      held = true;
    }
    engine.advanceArtwork();
  }
  expect(engine.parent(clip)).toBeUndefined();
  expect(clip.frame).toBe(
    roots.find((r) => r.label === 'before:impact' && r.phase === 'exit' && r.tick === 243)!.frame,
  );
});
