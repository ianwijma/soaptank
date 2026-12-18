import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import PROJECTILE_ART from '../src/game/data/projectile-art.json';
import { WEAPONS } from '../src/game/data/weapons';
import { shotRadius } from '../src/game/render/dewdrop-shots';
import { BEAM_W } from '../src/game/render/beam-view';
import { ShotBatch, newLookRadius, type ShotInput } from '../src/game/render/photoreal/shot-pack';
import { SHOT_FRAGMENT } from '../src/game/render/photoreal/shot-shader-source';
import { SPECIAL_FLOATS, SpecialBatch } from '../src/game/render/photoreal/special-pack';
import {
  BEAM_HEAD_RADIUS,
  MAX_TRACKED,
  SHOT_LOOK,
  SLUG_HALF_WIDTH,
  SPECIAL_CABLE,
  SPECIAL_LOOK,
  SPECIAL_TETHER,
  STATUS_BAND,
  TORPEDO_HALF_WIDTH,
  type SpecialKind,
  WAKE_POINTS,
  WAKE_STEP,
  WakeBook,
  shotAngle,
  shotBand,
  shotLook,
  shotSide,
  shotUnit,
  specialKind,
} from '../src/game/render/photoreal/shots-map';
import type { Projectile, ProjectileKind } from '../src/game/core/types';

const KINDS: ProjectileKind[] = [
  'shell',
  'seeker',
  'pierce',
  'ricochet',
  'leech',
  'grow',
  'push',
  'rocket',
  'mine',
  'seekerMine',
  'spin',
  'infect',
  'star',
  'cluster',
  'singularity',
  'apocalypse',
  'beam',
  'healBeam',
  'whip',
  'buster',
  'flak',
  'sapper',
  'orbital',
  'turret',
  'builder',
];

test('the mapping table covers every projectile kind exactly once', () => {
  expect(Object.keys(SHOT_LOOK).sort()).toEqual([...KINDS].sort());
  for (const kind of KINDS)
    expect(['slug', 'torpedo', 'special', 'today']).toContain(shotLook(kind));
});

const SPECIAL: ProjectileKind[] = [
  'sapper',
  'mine',
  'seekerMine',
  'grow',
  'push',
  'beam',
  'healBeam',
  'whip',
  'buster',
  'flak',
  'apocalypse',
  'singularity',
  'turret',
  'builder',
];

test('decisions 205 and 206 mapping: slugs, torpedoes, 14 special kinds, none left as today', () => {
  const of = (look: string): string[] => KINDS.filter((k) => shotLook(k) === look).sort();
  expect(of('slug')).toEqual(
    ['shell', 'pierce', 'ricochet', 'leech', 'star', 'spin', 'cluster'].sort(),
  );
  expect(of('torpedo')).toEqual(['seeker', 'orbital', 'rocket', 'infect'].sort());
  expect(of('special')).toEqual([...SPECIAL].sort());
  expect(of('today')).toEqual([]);
});

test('every special kind has its own object number and a drawn size that reads on a phone', () => {
  expect(Object.keys(SPECIAL_LOOK).sort()).toEqual([...SPECIAL].sort());
  const ids = Object.values(SPECIAL_LOOK).map((l) => l.id);
  expect(new Set(ids).size).toBe(14);
  expect(ids.sort((a, b) => a - b)).toEqual(Array.from({ length: 14 }, (_, i) => i));
  expect(SPECIAL_TETHER).toBe(14);
  expect(SPECIAL_CABLE).toBe(15);
  for (const { body } of Object.values(SPECIAL_LOOK)) expect(body).toBeGreaterThan(0.3);
  for (const kind of KINDS) expect(specialKind(kind) !== undefined).toBe(SPECIAL.includes(kind));
});

test('side colours: player and ally blue (0), enemy pink (1)', () => {
  expect(shotSide({ enemy: false })).toBe(0);
  expect(shotSide({ enemy: true })).toBe(1);
});

test('status shells get an effect band, other shots none', () => {
  expect(shotBand({ kind: 'shell', status: 'sticky' })).toBe(STATUS_BAND.sticky! + 1);
  expect(shotBand({ kind: 'shell', status: 'ink' })).toBe(STATUS_BAND.ink! + 1);
  expect(shotBand({ kind: 'shell', status: 'jam' })).toBe(STATUS_BAND.jam! + 1);
  expect(shotBand({ kind: 'shell' })).toBe(0);
  expect(shotBand({ kind: 'shell', status: 'stun' })).toBe(0);
  expect(shotBand({ kind: 'seeker', status: 'sticky' })).toBe(0);
  expect(shotBand({ kind: 'infect', status: 'infect' })).toBe(0);
});

test('orientation follows the velocity direction, degrees to radians', () => {
  expect(shotAngle(0)).toBe(0);
  expect(shotAngle(90)).toBeCloseTo(Math.PI / 2);
  expect(shotAngle(-180)).toBeCloseTo(-Math.PI);
});

test('the body of a slug or torpedo is as thick as the New look bullet (decision 228)', () => {
  // The unit is the radius over the body's half thickness, whatever the zoom; no floor or cap.
  expect(2 * SLUG_HALF_WIDTH * shotUnit(6, 0.5)).toBeCloseTo(2 * 6 * 0.5, 9);
  expect(2 * TORPEDO_HALF_WIDTH * shotUnit(6, 2, true)).toBeCloseTo(2 * 6 * 2, 9);
  expect(shotUnit(0.1, 0.5)).toBeCloseTo(0.05 / SLUG_HALF_WIDTH, 9);
  expect(shotUnit(600, 5)).toBeCloseTo(3000 / SLUG_HALF_WIDTH, 9);
  // The shader draws the body at exactly those half thicknesses.
  expect(SHOT_FRAGMENT).toContain(
    `hw = torp ? ${TORPEDO_HALF_WIDTH.toFixed(2)} : ${SLUG_HALF_WIDTH.toFixed(2)};`,
  );
  expect(BEAM_HEAD_RADIUS).toBe(BEAM_W / 2);
});

// A shot the way `spawnVolley` builds it: the hit radius is twice the weapon's size, the art is the
// weapon's own (`projectile-art.json`).
function weaponShot(id: number): Projectile {
  const spec = WEAPONS[id]!,
    art = (PROJECTILE_ART as Record<string, { symbol: number; scale: number }>)[id]!;
  return {
    kind: spec.kind ?? 'shell',
    radius: 2 * (spec.size ?? 1),
    symbol: art.symbol,
    artScale: art.scale,
    x: 0,
    y: 0,
    angle: 0,
    heading: 0,
    age: 0,
    enemy: false,
  } as unknown as Projectile;
}
const shotInput = (id: number, uid = 1) => ({ ...weaponShot(id), uid }) as unknown as ShotInput;

test('the drawn body thickness of slugs and torpedoes equals the New look bullet diameter within 2%', () => {
  for (const fieldScale of [0.5, 1, 2])
    for (const id of [2003, 2005, 2001, 2002, 3008, 3015, 3009]) {
      const b = weaponShot(id),
        look = shotLook(b.kind);
      if (look !== 'slug' && look !== 'torpedo') continue;
      const batch = new ShotBatch();
      batch.begin();
      expect(batch.add({ x: 0, y: 0, scale: fieldScale }, shotInput(id), undefined, 1)).toBe(true);
      const half = look === 'torpedo' ? TORPEDO_HALF_WIDTH : SLUG_HALF_WIDTH,
        thickness = 2 * half * batch.body[2]!,
        want = 2 * shotRadius(b) * fieldScale;
      expect(Math.abs(thickness / want - 1)).toBeLessThan(0.02);
    }
  // A big cannon's shot is clearly thicker than the Machine Gun's.
  expect(newLookRadius(shotInput(3008))).toBeGreaterThan(5 * newLookRadius(shotInput(2003)));
  expect(newLookRadius(shotInput(2002))).toBeGreaterThan(2 * newLookRadius(shotInput(2003)));
});

test('the visible body radius of a special shot equals the New look radius within 5%', () => {
  const kinds: [number, SpecialKind][] = [
    [2012, 'buster'],
    [2015, 'grow'],
    [3017, 'apocalypse'],
    [3020, 'singularity'],
    [4009, 'mine'],
    [4012, 'sapper'],
    [4021, 'seekerMine'],
    [5004, 'flak'],
    [3014, 'whip'],
  ];
  for (const fieldScale of [0.5, 1])
    for (const [id, kind] of kinds) {
      const b = weaponShot(id);
      expect(b.kind).toBe(kind);
      const batch = new SpecialBatch();
      batch.begin();
      batch.add(
        { x: 0, y: 0, scale: fieldScale },
        { ...shotInput(id), beamLength: 0 } as never,
        undefined,
        {
          whip: [
            { x: 0, y: 0 },
            { x: 5, y: 0 },
          ],
        },
      );
      // A whip of two samples is one cable link, a bead, and the glowing tip bead: take the first bead.
      const unit = batch.data[kind === 'whip' ? SPECIAL_FLOATS + 2 : 2]!,
        body = unit * SPECIAL_LOOK[kind].body,
        want = shotRadius(b) * fieldScale;
      expect(Math.abs(body / want - 1)).toBeLessThan(0.05);
    }
  // A beam's emitter is the New look beam's head.
  const beam = new SpecialBatch();
  beam.begin();
  beam.add({ x: 0, y: 0, scale: 1 }, shotInput(2017), undefined);
  expect(beam.data[2]! * SPECIAL_LOOK.beam.body).toBeCloseTo(BEAM_W / 2, 5);
});

test('the wake history is bounded per shot and drops shots that are gone', () => {
  const book = new WakeBook();
  book.begin();
  let wake;
  for (let i = 0; i < 100; i++) {
    book.begin();
    wake = book.note(1, i * WAKE_STEP, 0);
  }
  expect(wake!.count).toBe(WAKE_POINTS);
  expect(wake!.xs[0]).toBe(99 * WAKE_STEP);
  // A shot that stands still adds no points.
  book.begin();
  expect(book.note(2, 0, 0)!.count).toBe(1);
  book.begin();
  expect(book.note(2, 1, 0)!.count).toBe(1);
  book.end();
  expect(book.size).toBe(1);
  book.begin();
  book.note(3, 0, 0);
  book.end();
  expect(book.size).toBe(1);
});

test('the history never tracks more shots than its cap', () => {
  const book = new WakeBook();
  book.begin();
  for (let uid = 0; uid < MAX_TRACKED + 50; uid++) book.note(uid, 0, 0);
  expect(book.size).toBe(MAX_TRACKED);
});

test('the new shot files do not import the simulation', () => {
  const dir = join(import.meta.dir, '../src/game/render/photoreal');
  for (const file of readdirSync(dir).filter((f) => /^shots/.test(f))) {
    const source = readFileSync(join(dir, file), 'utf8');
    expect(source).not.toMatch(/from '[^']*simulation/);
  }
});
