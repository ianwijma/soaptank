import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BASE_UNIT,
  MAX_TRACKED,
  SHOT_LOOK,
  SPECIAL_CABLE,
  SPECIAL_LOOK,
  SPECIAL_TETHER,
  STATUS_BAND,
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
import type { ProjectileKind } from '../src/game/core/types';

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
  for (const { radius } of Object.values(SPECIAL_LOOK)) expect(radius).toBeGreaterThanOrEqual(4);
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

test('drawn size grows with the hit size, bounded, and never below the phone floor', () => {
  expect(shotUnit(2, 0.4)).toBe(BASE_UNIT);
  expect(shotUnit(5, 0.5)).toBeGreaterThan(shotUnit(2, 0.5));
  expect(shotUnit(60, 5)).toBeLessThanOrEqual(16);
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
