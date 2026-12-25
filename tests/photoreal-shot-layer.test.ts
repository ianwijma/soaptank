import { expect, spyOn, test } from 'bun:test';
import type { ProjectileKind } from '../src/game/core/types';
import { MAX_SPECIAL } from '../src/game/render/photoreal/special-pack';
import {
  LOOK_SLUG,
  LOOK_TORPEDO,
  MAX_SHOTS,
  MAX_WAKE,
  SHOT_FLOATS,
  WAKE_FLOATS,
  ShotBatch,
  type ShotInput,
  type ShotPlace,
} from '../src/game/render/photoreal/shot-pack';
import {
  SHOT_FRAGMENT,
  SHOT_VERTEX,
  WAKE_FRAGMENT,
  WAKE_VERTEX,
} from '../src/game/render/photoreal/shot-shader-source';
import {
  SHOT_LOOK,
  WAKE_POINTS,
  WAKE_STEP,
  shotUnit,
} from '../src/game/render/photoreal/shots-map';

const PLACE: ShotPlace = { x: 100, y: 50, scale: 2 };
const shot = (kind: ProjectileKind, over: Partial<ShotInput> = {}): ShotInput => ({
  uid: 1,
  enemy: false,
  kind,
  radius: 2,
  angle: 90,
  x: 10,
  y: 20,
  ...over,
});
const kindsOf = (look: string) =>
  (Object.keys(SHOT_LOOK) as ProjectileKind[]).filter((k) => SHOT_LOOK[k] === look);

test('the batch refuses every kind that keeps its own look', () => {
  const batch = new ShotBatch();
  batch.begin();
  for (const kind of kindsOf('today'))
    expect(batch.add(PLACE, shot(kind), undefined, 1)).toBe(false);
  expect(batch.bodies).toBe(0);
  expect(batch.wakes).toBe(0);
});

test('the batch takes every slug kind', () => {
  const batch = new ShotBatch();
  batch.begin();
  const slugs = kindsOf('slug');
  expect(slugs.length).toBe(7);
  slugs.forEach((kind, i) =>
    expect(batch.add(PLACE, shot(kind, { uid: i + 1 }), undefined, 1)).toBe(true),
  );
  expect(batch.bodies).toBe(7);
});

test('the batch takes every torpedo kind, with the torpedo look and no band', () => {
  const batch = new ShotBatch();
  batch.begin();
  const torpedoes = kindsOf('torpedo');
  expect(torpedoes.length).toBe(4);
  torpedoes.forEach((kind, i) =>
    expect(
      batch.add(PLACE, shot(kind, { uid: i + 1, enemy: true, status: 'ink' }), undefined, 1),
    ).toBe(true),
  );
  expect(batch.bodies).toBe(4);
  for (let i = 0; i < 4; i++) {
    expect(batch.body[i * SHOT_FLOATS + 4]).toBe(1);
    expect(batch.body[i * SHOT_FLOATS + 5]).toBe(0);
    expect(batch.body[i * SHOT_FLOATS + 6]).toBe(LOOK_TORPEDO);
  }
});

test('the shader tells the torpedo from the slug by its look number', () => {
  expect(SHOT_FRAGMENT).toContain('bool torp = vB.z > 0.5;');
});

test('a body instance holds the place, unit, angle, side, band, look and alpha', () => {
  const batch = new ShotBatch();
  batch.begin();
  const b = shot('shell', { enemy: true, radius: 4, status: 'ink', artAlpha: 0.5 });
  expect(batch.add({ ...PLACE, alpha: 0.5 }, b, undefined, 0.8)).toBe(true);
  const d = batch.body;
  expect(d[0]).toBe(100 + 10 * 2);
  expect(d[1]).toBe(50 + 20 * 2);
  expect(d[2]).toBeCloseTo(shotUnit(0.65 * 4, 2), 5);
  expect(d[3]).toBeCloseTo(Math.PI / 2, 5);
  expect(d[4]).toBe(1);
  expect(d[5]).toBe(0x7a3fc8 + 1);
  expect(d[6]).toBe(LOOK_SLUG);
  expect(d[7]).toBeCloseTo(0.25, 5);
  expect(batch.light).toBe(0.8);
});

test('a plain player slug has side 0 and no band', () => {
  const batch = new ShotBatch();
  batch.begin();
  batch.add(PLACE, shot('pierce'), undefined, 1);
  expect(batch.body[4]).toBe(0);
  expect(batch.body[5]).toBe(0);
});

test('the smoothed place and angle win over the rules', () => {
  const batch = new ShotBatch();
  batch.begin();
  batch.add(PLACE, shot('shell'), { x: 12, y: 22, angles: [180] }, 1);
  expect(batch.body[0]).toBe(100 + 12 * 2);
  expect(batch.body[3]).toBeCloseTo(Math.PI, 5);
});

test('the batch does not change the shot', () => {
  const batch = new ShotBatch();
  batch.begin();
  const b = shot('shell');
  const copy = { ...b };
  batch.add(PLACE, b, { x: 1, y: 2, angles: [3] }, 1);
  expect(b).toEqual(copy);
});

test('a shot beyond the capacity is taken and not drawn, warned once: never another look', () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  const batch = new ShotBatch();
  for (let frame = 0; frame < 2; frame++) {
    batch.begin();
    for (let i = 0; i < MAX_SHOTS; i++)
      expect(batch.add(PLACE, shot('shell', { uid: i + 1 }), undefined, 1)).toBe(true);
    for (const uid of [MAX_SHOTS + 1, MAX_SHOTS + 2])
      expect(batch.add(PLACE, shot('shell', { uid }), undefined, 1)).toBe(true);
    for (let i = 0; i < MAX_SPECIAL; i++)
      expect(batch.add(PLACE, shot('mine'), undefined, 1)).toBe(true);
    expect(batch.add(PLACE, shot('mine'), undefined, 1)).toBe(true);
    batch.end();
    expect([batch.bodies, batch.special.count]).toEqual([MAX_SHOTS, MAX_SPECIAL]);
  }
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});

test('a moving shot grows a wake that fades with age and stays bounded', () => {
  const batch = new ShotBatch();
  for (let frame = 0; frame < 40; frame++) {
    batch.begin();
    batch.add(PLACE, shot('shell'), { x: frame * WAKE_STEP, y: 0, angles: [0] }, 1);
    batch.end();
  }
  expect(batch.wakes).toBe(WAKE_POINTS - 1);
  const alphas = Array.from({ length: batch.wakes }, (_, i) => batch.wake[i * WAKE_FLOATS + 3]!);
  for (let i = 1; i < alphas.length; i++) expect(alphas[i]!).toBeLessThan(alphas[i - 1]!);
  expect(batch.wakes).toBeLessThanOrEqual(MAX_WAKE);
});

test('the wake of a shot that is gone is dropped', () => {
  const batch = new ShotBatch();
  batch.begin();
  batch.add(PLACE, shot('shell'), { x: 0, y: 0, angles: [0] }, 1);
  batch.end();
  batch.begin();
  batch.add(PLACE, shot('shell'), { x: 40, y: 0, angles: [0] }, 1);
  batch.end();
  expect(batch.wakes).toBe(1);
  batch.begin();
  batch.end();
  batch.begin();
  batch.add(PLACE, shot('shell'), { x: 80, y: 0, angles: [0] }, 1);
  expect(batch.wakes).toBe(0);
});

test('the arrays fit the textures the layer makes', () => {
  const batch = new ShotBatch();
  expect(batch.body.length).toBe(MAX_SHOTS * SHOT_FLOATS);
  expect(batch.wake.length).toBe(MAX_WAKE * WAKE_FLOATS);
});

test('the shader sources read what the batch writes', () => {
  expect(SHOT_VERTEX).toContain('#version 300 es');
  expect(SHOT_VERTEX).toContain('in vec2 aPosition;');
  expect(SHOT_VERTEX).toContain('uniform sampler2D uData;');
  expect(SHOT_VERTEX).toContain('texelFetch(uData, ivec2(0, id), 0)');
  expect(SHOT_VERTEX).toContain('texelFetch(uData, ivec2(1, id), 0)');
  expect(SHOT_FRAGMENT).toContain('uniform vec4 uLook;');
  expect(SHOT_FRAGMENT).toContain('finalColor');
  expect(SHOT_FRAGMENT).toContain('vec3(0.24, 0.61, 1.0)');
  expect(SHOT_FRAGMENT).toContain('vec3(1.0, 0.37, 0.69)');
  expect(WAKE_VERTEX).toContain('texelFetch(uData, ivec2(0, gl_InstanceID), 0)');
  expect(WAKE_FRAGMENT).toContain('uniform vec4 uLook;');
  // GLSL ES 3.00 reserved words must not be used as names.
  for (const source of [SHOT_VERTEX, SHOT_FRAGMENT, WAKE_VERTEX, WAKE_FRAGMENT])
    expect(source).not.toMatch(/\b(half|packed|sample|common|input|output)\b\s*[=;]/);
});
