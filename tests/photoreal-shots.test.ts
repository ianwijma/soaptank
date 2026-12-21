import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import PROJECTILE_ART from '../src/game/data/projectile-art.json';
import { WEAPONS } from '../src/game/data/weapons';
import { shotRadius } from '../src/game/render/dewdrop-shots';
import { newLookRadius, type ShotInput } from '../src/game/render/photoreal/shot-pack';
import {
  BASE_UNIT,
  MAX_TRACKED,
  MAX_UNIT,
  MIN_UNIT,
  REF_RADIUS,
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

test('drawn size follows the New look radius, bounded, and a plain slug reads at phone scale', () => {
  // A plain slug (New-look radius 6) is the phone floor at phone scales.
  expect(shotUnit(REF_RADIUS, 0.4)).toBeCloseTo(BASE_UNIT, 5);
  expect(shotUnit(REF_RADIUS, 0.6)).toBeCloseTo(BASE_UNIT, 5);
  expect(shotUnit(15, 0.5)).toBeGreaterThan(shotUnit(REF_RADIUS, 0.5));
  expect(shotUnit(0.1, 0.5)).toBe(MIN_UNIT);
  expect(shotUnit(600, 5)).toBe(MAX_UNIT);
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
const drawnUnit = (id: number, fieldScale: number) => {
  const b = weaponShot(id);
  return shotUnit(newLookRadius(b as unknown as ShotInput), fieldScale);
};

test('shot sizes keep the New look ratios to the Machine Gun slug at every zoom (decision 227)', () => {
  for (const fieldScale of [0.5, 1])
    for (const id of [3008, 2002, 2005]) {
      const want = shotRadius(weaponShot(id)) / shotRadius(weaponShot(2003)),
        got = drawnUnit(id, fieldScale) / drawnUnit(2003, fieldScale);
      expect(Math.abs(got / want - 1)).toBeLessThan(0.1);
    }
  // A big cannon's shot is clearly bigger than the Machine Gun's.
  for (const fieldScale of [0.5, 1]) {
    expect(drawnUnit(3008, fieldScale)).toBeGreaterThan(1.5 * drawnUnit(2003, fieldScale));
    expect(drawnUnit(2002, fieldScale)).toBeGreaterThan(1.5 * drawnUnit(2003, fieldScale));
  }
  // The plain slug stays at the phone floor.
  expect(drawnUnit(2003, 0.5)).toBeCloseTo(BASE_UNIT, 0);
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
