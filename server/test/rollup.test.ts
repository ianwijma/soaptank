import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { FOLDED_DAY, rollUpUses } from '../src/jobs/rollup';
import { JOBS, isJobName } from '../src/jobs';
import { recentFromDay } from '../src/routes/tanks';
import { tankVersions, useCounts, useRuns } from '../src/schema';
import { FUTURE_SKEW_MS, LATE_REPORT_WINDOW_MS } from '../src/uses';
import { NOW, TEST_AUTH, addTank, addUser, throwawayDatabase } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
const dayAgo = (n: number, now = NOW) => new Date(now - n * DAY).toISOString().slice(0, 10);

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const owner = addUser(connection, { handle: 'ann' });
  const tank = addTank(connection, owner);
  const other = addTank(connection, owner, { name: 'Other tank' });
  const count = (
    tankId: string,
    day: string,
    n: number,
    kind: 'chosen' | 'pack' = 'chosen',
    version = 1,
  ) => connection.db.insert(useCounts).values({ tankId, version, day, kind, count: n }).run();
  const rows = () =>
    connection.db
      .select()
      .from(useCounts)
      .all()
      .sort((a, b) => `${a.tankId}${a.day}${a.kind}`.localeCompare(`${b.tankId}${b.day}${b.kind}`));
  const sum = (filter: (day: string) => boolean = () => true) =>
    rows()
      .filter((r) => filter(r.day))
      .reduce((n, r) => n + r.count, 0);
  const figures = async (now = NOW) => {
    const app = createApp(connection, { now: () => now, auth: TEST_AUTH });
    const body = (await (await app.request('/tanks?tier=1')).json()) as {
      items: { id: string; uses: { total: number; recent: number } }[];
    };
    return Object.fromEntries(body.items.map((i) => [i.id, i.uses]));
  };
  return { connection, tank, other, count, rows, sum, figures };
}

describe('the use roll-up', () => {
  test('folds the days before the 30-day window and leaves the window alone', () => {
    const { connection, tank, count, rows } = world();
    const first = recentFromDay(NOW);
    count(tank, dayAgo(60), 3);
    count(tank, dayAgo(31), 4);
    count(tank, dayAgo(30), 5); // the day before the window starts: folded
    count(tank, first, 7); // the first day of the window: kept
    count(tank, dayAgo(0), 11);
    const result = rollUpUses(connection, NOW);
    expect(result).toEqual({ windowStarts: first, daysFolded: 3, usesFolded: 12, runsDropped: 0 });
    expect(rows().map((r) => [r.day, r.count])).toEqual([
      [FOLDED_DAY, 12],
      [first, 7],
      [dayAgo(0), 11],
    ]);
  });

  test('keeps the version and the kind apart when it folds', () => {
    const { connection, tank, count, rows } = world();
    connection.db
      .insert(tankVersions)
      .values({
        tankId: tank,
        version: 2,
        code: 'c',
        usableAsEnemy: true,
        usableByPlayer: false,
        publishedAt: NOW,
        tier: 1,
        stats: '{}',
        statsVersion: 1,
      })
      .run();
    count(tank, dayAgo(40), 2, 'chosen', 1);
    count(tank, dayAgo(41), 3, 'chosen', 1);
    count(tank, dayAgo(40), 5, 'pack', 1);
    count(tank, dayAgo(40), 7, 'chosen', 2);
    rollUpUses(connection, NOW);
    expect(
      rows()
        .map((r) => [r.version, r.kind, r.day, r.count])
        .sort(),
    ).toEqual([
      [1, 'chosen', FOLDED_DAY, 5],
      [1, 'pack', FOLDED_DAY, 5],
      [2, 'chosen', FOLDED_DAY, 7],
    ]);
  });

  test('the overall and the recent figure are the same before and after, as the public reads them', async () => {
    const { connection, tank, other, count, figures } = world();
    count(tank, dayAgo(90), 10);
    count(tank, dayAgo(45), 20, 'pack');
    count(tank, dayAgo(3), 4);
    count(other, dayAgo(33), 6);
    count(other, dayAgo(1), 1);
    const before = await figures();
    expect(before[tank]).toEqual({ total: 34, recent: 4 });
    expect(before[other]).toEqual({ total: 7, recent: 1 });
    rollUpUses(connection, NOW);
    expect(await figures()).toEqual(before);
  });

  test('a second run on the same clock changes nothing', () => {
    const { connection, tank, count, rows } = world();
    count(tank, dayAgo(50), 8);
    count(tank, dayAgo(2), 2);
    rollUpUses(connection, NOW);
    const once = rows();
    expect(rollUpUses(connection, NOW)).toEqual({
      windowStarts: recentFromDay(NOW),
      daysFolded: 0,
      usesFolded: 0,
      runsDropped: 0,
    });
    expect(rows()).toEqual(once);
  });

  test('a later clock folds what has left the window, and the folded row only grows', () => {
    const { connection, tank, count, rows, sum } = world();
    count(tank, dayAgo(40), 5);
    count(tank, dayAgo(5), 3); // 5 days before NOW
    rollUpUses(connection, NOW);
    expect(rows().map((r) => [r.day, r.count])).toEqual([
      [FOLDED_DAY, 5],
      [dayAgo(5), 3],
    ]);
    const later = NOW + 30 * DAY; // the 5-day-old row is now 35 days old
    rollUpUses(connection, later);
    expect(rows().map((r) => [r.day, r.count])).toEqual([[FOLDED_DAY, 8]]);
    expect(sum()).toBe(8);
  });

  test('a run is dropped when it was counted more than the late-report window ago', () => {
    const { connection, tank, other } = world();
    const run = (runId: string, tankId: string, countedAt: number) =>
      connection.db
        .insert(useRuns)
        .values({ runId, tankId, version: 1, kind: 'chosen', countedAt })
        .run();
    const gone = LATE_REPORT_WINDOW_MS + FUTURE_SKEW_MS;
    run('old-run', tank, NOW - gone - 1);
    run('edge-run', tank, NOW - gone);
    // Counted just over 7 days ago, but it may have claimed to start 5 minutes later: kept.
    run('skew-run', other, NOW - LATE_REPORT_WINDOW_MS - 1);
    run('new-run', other, NOW - DAY);
    const result = rollUpUses(connection, NOW);
    expect(result.runsDropped).toBe(1);
    expect(
      connection.db
        .select()
        .from(useRuns)
        .all()
        .map((r) => r.runId)
        .sort(),
    ).toEqual(['edge-run', 'new-run', 'skew-run']);
  });

  test('does nothing, and says so, on an empty database', () => {
    const { connection } = world();
    expect(rollUpUses(connection, NOW)).toEqual({
      windowStarts: recentFromDay(NOW),
      daysFolded: 0,
      usesFolded: 0,
      runsDropped: 0,
    });
  });
});

describe('the job list', () => {
  test('rollup is a job and a made-up name is not', () => {
    expect(isJobName('rollup')).toBe(true);
    expect(isJobName('nothing')).toBe(false);
    expect(isJobName('toString')).toBe(false);
  });

  test('the rollup job takes the clock it is given', () => {
    const { connection, tank, count } = world();
    count(tank, dayAgo(50), 9);
    const result = JOBS.rollup!({ connection, now: NOW }) as { usesFolded: number };
    expect(result.usesFolded).toBe(9);
  });
});
