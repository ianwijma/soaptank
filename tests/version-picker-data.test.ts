import { describe, expect, test } from 'bun:test';
import { readWorkshopTank, type WorkshopTank } from '../src/game/core/workshop-api';
import {
  PICKER_GONE,
  PICKER_OFFLINE,
  PICKER_PARALLEL,
  PICKER_PARTIAL,
  loadPickerVersions,
} from '../src/game/services/version-picker-data';
import { WorkshopError, type WorkshopClient } from '../src/game/services/workshop-client';

function answer(version: number, latest: number): WorkshopTank {
  const summary = (v: number) => ({
    version: v,
    changeNote: null,
    publishedAt: 1,
    tier: 1,
    usableAsEnemy: true,
    usableByPlayer: true,
  });
  return readWorkshopTank({
    id: 't',
    name: 'Tank',
    publisher: { id: 'p', handle: 'bob' },
    latestVersion: latest,
    uses: { total: 1, recent: 1 },
    createdAt: 1,
    updatedAt: 2,
    version: {
      ...summary(version),
      code: `code-${version}`,
      fromLevel: null,
      stats: null,
      statsVersion: 1,
    },
    versions: Array.from({ length: latest }, (_, i) => summary(i + 1)),
  });
}

/** A client that records the calls and the most it was asked at once. */
function fake(
  latest: number,
  fail: (version?: number) => boolean = () => false,
  kind: 'unreachable' | 'not-found' = 'unreachable',
) {
  const calls: (number | undefined)[] = [];
  let live = 0,
    most = 0;
  const client: () => WorkshopClient = () => ({
    list: () => Promise.reject(new WorkshopError('refused', 'no list')),
    publisher: () => Promise.reject(new WorkshopError('refused', 'no publisher')),
    exists: () => Promise.reject(new WorkshopError('refused', 'no exists')),
    packs: () => Promise.reject(new WorkshopError('refused', 'no packs')),
    pack: () => Promise.reject(new WorkshopError('refused', 'no packs')),
    tank: async (_id, version) => {
      calls.push(version);
      live += 1;
      most = Math.max(most, live);
      await new Promise((resolve) => setTimeout(resolve, 2));
      live -= 1;
      if (fail(version)) throw new WorkshopError(kind, 'down');
      return answer(version ?? latest, latest);
    },
  });
  return { client, calls, most: () => most };
}

describe('loading the versions of a tank', () => {
  test('asks for the tank, then every other version, newest first, a few at a time', async () => {
    const server = fake(8);
    const got: number[] = [];
    let tank: WorkshopTank | null = null;
    const message = await loadPickerVersions(
      't',
      {
        cancelled: () => false,
        onTank: (t) => (tank = t),
        onVersion: (t) => got.push(t.version.version),
      },
      server.client,
    );
    expect(message).toBeNull();
    expect(server.calls[0]).toBeUndefined();
    expect(server.calls.slice(1)).toEqual([7, 6, 5, 4, 3, 2, 1]);
    expect(new Set(got)).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8]));
    expect(got[0]).toBe(8);
    expect(tank!.latestVersion).toBe(8);
    expect(server.most()).toBeLessThanOrEqual(PICKER_PARALLEL);
  });

  test('a workshop that cannot be reached says so and gives nothing', async () => {
    const server = fake(3, () => true);
    const got: number[] = [];
    const message = await loadPickerVersions(
      't',
      { cancelled: () => false, onTank: () => {}, onVersion: (t) => got.push(t.version.version) },
      server.client,
    );
    expect(message).toBe(PICKER_OFFLINE);
    expect(got).toEqual([]);
  });

  test('a tank the workshop no longer has is told apart from a workshop out of reach', async () => {
    const server = fake(3, () => true, 'not-found');
    const message = await loadPickerVersions(
      't',
      { cancelled: () => false, onTank: () => {}, onVersion: () => {} },
      server.client,
    );
    expect(message).toBe(PICKER_GONE);
  });

  test('a version that does not come is a gap, and the others still load', async () => {
    const server = fake(4, (version) => version === 2);
    const got: number[] = [];
    const message = await loadPickerVersions(
      't',
      { cancelled: () => false, onTank: () => {}, onVersion: (t) => got.push(t.version.version) },
      server.client,
    );
    expect(message).toBe(PICKER_PARTIAL);
    expect(new Set(got)).toEqual(new Set([1, 3, 4]));
  });

  test('a picker that closed stops asking and says nothing', async () => {
    const server = fake(6);
    let closed = false;
    const message = await loadPickerVersions(
      't',
      {
        cancelled: () => closed,
        onTank: () => {},
        onVersion: () => {
          closed = true;
        },
      },
      server.client,
    );
    expect(message).toBeNull();
    // The tank, and at most the versions already under way when it closed.
    expect(server.calls.length).toBeLessThanOrEqual(1 + PICKER_PARALLEL);
  });
});
