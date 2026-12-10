import { expect, test } from 'bun:test';
import { ownKey } from '../src/game/core/library-order';
import { defaultProfile } from '../src/game/core/profile-validation';
import { encodeBuildCode, decodeBuildCode } from '../src/game/core/tank-code-v2';
import type { Profile, TankDesign } from '../src/game/core/types';
import { applySave, saveCreatedTank } from '../src/game/services/profile';
import { designFromBuild } from '../src/game/services/tank-code-build';

// What a Save puts onto the profile as it is when the update runs (`applySave`): the new tank, the
// counter and the stamp, and nothing of what an update made meanwhile is put back.

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const design = (name: string): TankDesign => ({
  ...designFromBuild(decodeBuildCode(CODE), CODE),
  name,
});
const base: Profile = { ...defaultProfile(), id: 'p1', nextTankId: 10000001 };
const saved = saveCreatedTank(base, design('New Tank'), 5000);

test('on the profile the Save was made from, the answer is the saved profile', () => {
  expect(applySave(base, base, saved.profile)).toBe(saved.profile);
});

test('on a profile that changed meanwhile, the new tank and counter are added to it', () => {
  // A sync step added a tank (another id) and moved the counter, in the same frame.
  const other: TankDesign = { ...design('From Sync'), id: 'L10000077' };
  const live: Profile = {
    ...base,
    tanks: [...base.tanks, other],
    nextTankId: 10000002,
    libraryChanged: { [ownKey(other.id)]: 4000 },
    achievements: [...base.achievements, 'From elsewhere'],
  };
  const next = applySave(live, base, saved.profile);
  // Both tanks are there, once each; the sync's tank, counter, stamp and achievement stay.
  expect(next.tanks.map((tank) => tank.name)).toEqual([
    ...base.tanks.map((t) => t.name),
    'From Sync',
    'New Tank',
  ]);
  expect(next.nextTankId).toBe(10000002);
  expect(next.libraryChanged[ownKey(other.id)]).toBe(4000);
  expect(next.libraryChanged[ownKey(saved.tank.id)]).toBe(5000);
  expect(next.achievements).toContain('From elsewhere');
  // Every other field of the live profile is the live one.
  expect(next.id).toBe('p1');
});

test('the counter is never lowered, and a tank the live profile holds by id is not added twice', () => {
  const live: Profile = { ...base, nextTankId: 10000050 };
  const once = applySave(live, base, saved.profile);
  expect(once.nextTankId).toBe(10000050);
  const twice = applySave(once, base, saved.profile);
  expect(twice.tanks.filter((tank) => tank.id === saved.tank.id)).toHaveLength(1);
  expect(twice.tanks).toHaveLength(once.tanks.length);
});

test('a tank the live profile lost meanwhile (a delete) stays deleted', () => {
  const kept: TankDesign = { ...design('Kept'), id: 'L10000009' };
  const start: Profile = { ...base, tanks: [...base.tanks, kept] };
  const made = saveCreatedTank(start, design('Another'), 6000);
  const live: Profile = { ...start, tanks: start.tanks.filter((tank) => tank.id !== kept.id) };
  const next = applySave(live, start, made.profile);
  expect(next.tanks.map((tank) => tank.id)).not.toContain(kept.id);
  expect(next.tanks.map((tank) => tank.id)).toContain(made.tank.id);
});
