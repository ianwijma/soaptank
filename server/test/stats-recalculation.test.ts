import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { STAT_FORMULA_VERSION } from '../../src/game/simulation/tank-stats';
import { createApp } from '../src/app';
import { openDatabase, type Connection } from '../src/db';
import { migrateDatabase } from '../src/migrate';
import { setMonitoringForTests } from '../src/monitoring';
import {
  CURRENT_FORMULAS,
  hasStaleStats,
  recalculateStaleStats,
  type StatsFormulas,
} from '../src/stats-recalculation';
import { calculateStoredStats, checkTankCode } from '../src/tank-submission';
import { NOW, addUser, migrationsUpTo, throwawayDatabase, throwawayDirectory } from './helpers';

/**
 * Plan, workstream G, "Stats": the tier the server stores for filtering is a cached result,
 * recalculated when the formulas change. The tests use a test formula under a test-only version
 * higher than the stored one; the real formula version is not touched.
 */

const open: Connection[] = [];
const cleanups: (() => void)[] = [];
// The run's log lines go nowhere unless a test looks at them (`logged`).
let silence: (() => void) | undefined;
beforeEach(() => {
  silence = setMonitoringForTests({ sink: { out: () => {}, err: () => {} } });
});
afterEach(() => {
  silence?.();
  for (const connection of open.splice(0)) connection.close();
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** Log lines written while `work` runs. */
async function logged<T>(work: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = [];
  const restore = setMonitoringForTests({
    sink: { out: (line) => lines.push(line), err: (line) => lines.push(line) },
  });
  try {
    return { value: await work(), lines };
  } finally {
    restore();
  }
}

/** A test formula: the tier is the digit the code ends with, `bad` does not calculate. */
const TEST_FORMULAS: StatsFormulas = {
  version: 2,
  calculate: (code) =>
    code === 'bad' ? null : { tier: Number(code.slice(-1)), stats: { enemy: stats(code) } },
};
function stats(code: string) {
  return { tier: Number(code.slice(-1)), size: 1, health: 1, speed: 1, turnRate: 1 } as never;
}

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const owner = addUser(connection);
  const version = (tank: string, v: number) =>
    connection.sqlite
      .query<{ tier: number; stats: string; stats_version: number }, [string, number]>(
        'select tier, stats, stats_version from tank_versions where tank_id = ? and version = ?',
      )
      .get(tank, v)!;
  /** A published tank with one stored version per code, as the formulas version 1 left it (tier 1). */
  const seed = (
    id: string,
    codes: string[],
    extra: { removed?: boolean; hidden?: boolean; statsVersion?: number; tier?: number } = {},
  ) => {
    const { sqlite } = connection;
    sqlite.run('begin');
    sqlite.run(
      'insert into tanks (id, owner_id, name, latest_version, hidden_from_publisher_page, removed_at, removed_by, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        id,
        owner,
        'Test tank',
        codes.length,
        extra.hidden ? 1 : 0,
        extra.removed ? NOW : null,
        extra.removed ? owner : null,
        NOW,
        NOW,
      ],
    );
    codes.forEach((code, at) =>
      sqlite.run(
        "insert into tank_versions (tank_id, version, code, usable_as_enemy, usable_by_player, published_at, tier, stats, stats_version) values (?, ?, ?, 1, 0, ?, ?, '{}', ?)",
        [id, at + 1, code, NOW, extra.tier ?? 1, extra.statsVersion ?? 1],
      ),
    );
    sqlite.run('commit');
  };
  return { connection, owner, seed, version };
}

describe('recalculating the stored tier when the formulas change', () => {
  test('tiers and stats are worked out again, the version is recorded, and the filter follows', async () => {
    const { connection, seed, version } = world();
    seed('foam', ['code-4']);
    const app = createApp(connection, { now: () => NOW });
    const ids = async (tier: number) =>
      (
        (await (await app.request(`/tanks?tier=${tier}`)).json()) as { items: { id: string }[] }
      ).items.map((item) => item.id);
    expect(await ids(1)).toEqual(['foam']);
    expect(await ids(4)).toEqual([]);

    const { value } = await logged(() =>
      recalculateStaleStats(connection, { formulas: TEST_FORMULAS }),
    );
    expect(value).toEqual({
      version: 2,
      recalculated: 1,
      tierChanged: 1,
      failed: 0,
      interrupted: false,
    });
    expect(version('foam', 1)).toEqual({
      tier: 4,
      stats: JSON.stringify({ enemy: stats('code-4') }),
      stats_version: 2,
    });
    expect(await ids(1)).toEqual([]);
    expect(await ids(4)).toEqual(['foam']);
  });

  test('a second start does nothing: no read of a code, no log line', async () => {
    const { connection, seed } = world();
    seed('foam', ['code-4']);
    await recalculateStaleStats(connection, { formulas: TEST_FORMULAS });
    let calls = 0;
    const counting: StatsFormulas = {
      ...TEST_FORMULAS,
      calculate: (code) => {
        calls++;
        return TEST_FORMULAS.calculate(code);
      },
    };
    const { value, lines } = await logged(() =>
      recalculateStaleStats(connection, { formulas: counting }),
    );
    expect(value).toEqual({
      version: 2,
      recalculated: 0,
      tierChanged: 0,
      failed: 0,
      interrupted: false,
    });
    expect(calls).toBe(0);
    expect(lines).toEqual([]);
    expect(hasStaleStats(connection, 2)).toBe(false);
  });

  test('a start with the formula version unchanged recalculates nothing', async () => {
    const { connection, seed, version } = world();
    seed('foam', ['code-4']);
    // The stored rows are version 1; the program's formula version is still 1.
    expect(CURRENT_FORMULAS.version).toBe(STAT_FORMULA_VERSION);
    expect(STAT_FORMULA_VERSION).toBe(1);
    const before = version('foam', 1);
    const { value, lines } = await logged(() => recalculateStaleStats(connection));
    expect(value.recalculated).toBe(0);
    expect(lines).toEqual([]);
    expect(version('foam', 1)).toEqual(before);
  });

  test('an interrupted run resumes where the work is not done, and in the end all is', async () => {
    const { connection, seed, version } = world();
    for (let at = 1; at <= 5; at++) seed(`tank${at}`, [`code-${at}`]);
    let batches = 0;
    const first = await recalculateStaleStats(connection, {
      formulas: TEST_FORMULAS,
      batchSize: 2,
      pause: async () => {
        batches++;
      },
      shouldStop: () => batches >= 1,
    });
    // One batch of two went in; the program was told to stop.
    expect(first).toMatchObject({ recalculated: 2, interrupted: true });
    expect(hasStaleStats(connection, 2)).toBe(true);
    const done = () =>
      [1, 2, 3, 4, 5].filter((at) => version(`tank${at}`, 1).stats_version === 2).length;
    expect(done()).toBe(2);

    const second = await recalculateStaleStats(connection, {
      formulas: TEST_FORMULAS,
      batchSize: 2,
    });
    expect(second).toMatchObject({ recalculated: 3, interrupted: false, failed: 0 });
    expect(done()).toBe(5);
    expect([1, 2, 3, 4, 5].map((at) => version(`tank${at}`, 1).tier)).toEqual([1, 2, 3, 4, 5]);
    expect(hasStaleStats(connection, 2)).toBe(false);
  });

  test('a crash in the middle of a batch keeps nothing of that batch, and the next run does it', async () => {
    const { connection, seed, version } = world();
    seed('a', ['code-2']);
    seed('b', ['code-3']);
    // The database refuses the second row of the batch: its write is rolled back with the first.
    connection.sqlite.run(
      "create trigger refuse_b before update on tank_versions when new.tank_id = 'b' begin select raise(abort, 'disk'); end",
    );
    await expect(recalculateStaleStats(connection, { formulas: TEST_FORMULAS })).rejects.toThrow();
    expect(version('a', 1).stats_version).toBe(1);
    expect(version('b', 1).stats_version).toBe(1);
    connection.sqlite.run('drop trigger refuse_b');
    expect(await recalculateStaleStats(connection, { formulas: TEST_FORMULAS })).toMatchObject({
      recalculated: 2,
    });
    expect([version('a', 1).tier, version('b', 1).tier]).toEqual([2, 3]);
  });

  test('every version of every tank is done, removed and hidden ones too; a newer result is left', async () => {
    const { connection, seed, version } = world();
    seed('old', ['code-2', 'code-3', 'code-5']);
    seed('gone', ['code-4'], { removed: true });
    seed('hidden', ['code-6'], { hidden: true });
    // Calculated with a newer formula than the one in hand (an older image started late): left alone.
    seed('newer', ['code-6'], { statsVersion: 3, tier: 2 });
    await recalculateStaleStats(connection, { formulas: TEST_FORMULAS });
    expect([1, 2, 3].map((v) => version('old', v).tier)).toEqual([2, 3, 5]);
    expect(version('gone', 1)).toMatchObject({ tier: 4, stats_version: 2 });
    expect(version('hidden', 1)).toMatchObject({ tier: 6, stats_version: 2 });
    expect(version('newer', 1)).toMatchObject({ tier: 2, stats_version: 3 });
    // Nothing but the cached part changed: the trigger of a published version would have refused.
    const kept = connection.sqlite
      .query(
        'select code, usable_as_enemy, usable_by_player, published_at from tank_versions where tank_id = ?',
      )
      .all('gone');
    expect(kept).toEqual([
      { code: 'code-4', usable_as_enemy: 1, usable_by_player: 0, published_at: NOW },
    ]);
    // A restored tank is found under its new tier.
    connection.sqlite.run(
      "update tanks set removed_at = null, removed_by = null where id = 'gone'",
    );
    const app = createApp(connection, { now: () => NOW });
    const listed = (await (await app.request('/tanks?tier=4')).json()) as {
      items: { id: string }[];
    };
    expect(listed.items.map((item) => item.id)).toEqual(['gone']);
  });

  test('a build that no longer calculates keeps its result, is counted, and does not stop the run', async () => {
    const { connection, seed, version } = world();
    seed('a', ['code-2']);
    seed('broken', ['bad']);
    seed('z', ['code-3']);
    const { value, lines } = await logged(() =>
      recalculateStaleStats(connection, { formulas: TEST_FORMULAS, batchSize: 1 }),
    );
    expect(value).toMatchObject({ recalculated: 2, failed: 1, interrupted: false });
    expect(version('broken', 1)).toEqual({ tier: 1, stats: '{}', stats_version: 1 });
    expect(version('z', 1).stats_version).toBe(2);
    // It is told of as a warning with the count, nothing of the tank.
    const summary = JSON.parse(lines.at(-1)!) as Record<string, unknown>;
    expect(summary).toMatchObject({ level: 'warn', event: 'stats_recalculated', failed: 1 });
    expect(lines.join('\n')).not.toMatch(/broken|bad|code-/);
    // It is behind still, so the next start tries it once more (it is read once per run).
    expect(hasStaleStats(connection, 2)).toBe(true);
    expect(await recalculateStaleStats(connection, { formulas: TEST_FORMULAS })).toMatchObject({
      recalculated: 0,
      failed: 1,
    });
  });

  test('the log holds counts only', async () => {
    const { connection, seed } = world();
    seed('secret-tank-id', ['code-4']);
    const { lines } = await logged(() =>
      recalculateStaleStats(connection, { formulas: TEST_FORMULAS }),
    );
    const events = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(events.map((event) => event.event)).toEqual([
      'stats_recalculation_started',
      'stats_recalculated',
    ]);
    expect(Object.keys(events[1]).sort()).toEqual(
      [
        'event',
        'failed',
        'formulaVersion',
        'interrupted',
        'level',
        'ms',
        'recalculated',
        'tierChanged',
        'time',
      ].sort(),
    );
    expect(lines.join('\n')).not.toMatch(/secret-tank-id|code-4/);
  });

  test('the server gets a turn between batches, and a slow batch ends early', async () => {
    const { connection, seed } = world();
    for (let at = 1; at <= 4; at++) seed(`tank${at}`, [`code-${at}`]);
    let turns = 0;
    // A clock that moves 100 ms at every look: each batch is over its time after one version.
    let time = 0;
    const result = await recalculateStaleStats(connection, {
      formulas: TEST_FORMULAS,
      batchMs: 50,
      clock: () => (time += 100),
      pause: async () => {
        turns++;
      },
    });
    expect(result.recalculated).toBe(4);
    // Four batches of one version, a turn for the server between them.
    expect(turns).toBe(3);
  });

  test('it is the publish path’s own calculation, on the stored code', async () => {
    const { connection, seed, version } = world();
    const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
    const code = encodeBuildCode({
      enemy: true,
      player: true,
      parts: [part(1003), part(2001, 500)],
    });
    seed('real', [code], { tier: 6 });
    const checked = checkTankCode(code);
    if (!checked.ok) throw new Error('fixture');
    await recalculateStaleStats(connection, {
      formulas: { version: 2, calculate: calculateStoredStats },
    });
    expect(version('real', 1)).toEqual({
      tier: checked.tank.tier,
      stats: JSON.stringify(checked.tank.stats),
      stats_version: 2,
    });
    // A code that does not read is not a tank to calculate.
    expect(calculateStoredStats('ST2.not-a-code')).toBeNull();
  });
});

const ENTRY = join(import.meta.dir, '..', 'src', 'index.ts');

describe('the program recalculates at start, once', () => {
  async function freePort(): Promise<number> {
    const probe = Bun.serve({ port: 0, fetch: () => new Response('') });
    const { port } = probe;
    await probe.stop(true);
    return port as number;
  }
  /** Starts the program on the data file, waits until it listens, stops it, returns what it logged. */
  async function startAndStop(databasePath: string): Promise<string[]> {
    const port = await freePort();
    const child = Bun.spawn(['bun', ENTRY], {
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATABASE_PATH: databasePath },
      stdout: 'pipe',
      stderr: 'ignore',
    });
    for (let tries = 0; tries < 100; tries++) {
      try {
        await fetch(`http://127.0.0.1:${port}/healthz`);
        break;
      } catch {
        await Bun.sleep(50);
      }
    }
    // The work is done in the turns beside the requests; give it a moment.
    await Bun.sleep(300);
    child.kill('SIGTERM');
    expect(await child.exited).toBe(0);
    return (await new Response(child.stdout).text()).split('\n').filter(Boolean);
  }

  test('a row calculated with an older formula version is brought up; the next start does nothing', async () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const databasePath = join(dir.path, 'soaptank.sqlite');
    const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
    const code = encodeBuildCode({
      enemy: true,
      player: false,
      parts: [part(1003), part(2001, 500)],
    });
    const prepared = openDatabase(databasePath);
    migrateDatabase(prepared);
    prepared.sqlite.run("insert into users (id, created_at) values ('maker', 1)");
    prepared.sqlite.run('begin');
    prepared.sqlite.run(
      "insert into tanks (id, owner_id, name, latest_version, created_at, updated_at) values ('t1', 'maker', 'T', 1, 1, 1)",
    );
    // A result of formulas older than the program's (version 0; the program's is 1), with a tier it
    // would not give today.
    prepared.sqlite.run(
      "insert into tank_versions (tank_id, version, code, usable_as_enemy, usable_by_player, published_at, tier, stats, stats_version) values ('t1', 1, ?, 1, 0, 1, 6, '{}', 0)",
      [code],
    );
    prepared.sqlite.run('commit');
    prepared.close();

    const first = (await startAndStop(databasePath)).map((line) => JSON.parse(line));
    expect(first.map((line) => line.event)).toContain('stats_recalculated');
    expect(first.find((line) => line.event === 'stats_recalculated')).toMatchObject({
      formulaVersion: STAT_FORMULA_VERSION,
      recalculated: 1,
      failed: 0,
    });
    const after = openDatabase(databasePath);
    const row = after.sqlite
      .query<{ tier: number; stats_version: number }, []>(
        'select tier, stats_version from tank_versions',
      )
      .get()!;
    after.close();
    expect(row.stats_version).toBe(STAT_FORMULA_VERSION);
    const checked = checkTankCode(code);
    if (!checked.ok) throw new Error('fixture');
    expect(row.tier).toBe(checked.tank.tier);

    const second = (await startAndStop(databasePath)).map((line) => JSON.parse(line));
    expect(second.map((line) => line.event)).not.toContain('stats_recalculation_started');
  }, 30000);
});

describe('migration 0013 (the index on stats_version)', () => {
  test('rows survive and are not changed; the look for stale rows works on them', () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const connection = openDatabase(join(dir.path, 'soaptank.sqlite'));
    cleanups.push(() => connection.close());
    migrateDatabase(connection, migrationsUpTo(13, join(dir.path, 'old-migrations')));
    const { sqlite } = connection;
    sqlite.run("insert into users (id, created_at) values ('maker', 1)");
    sqlite.run('begin');
    sqlite.run(
      "insert into tanks (id, owner_id, name, latest_version, created_at, updated_at) values ('t1', 'maker', 'T', 1, 1, 1)",
    );
    sqlite.run(
      "insert into tank_versions (tank_id, version, code, usable_as_enemy, usable_by_player, published_at, tier, stats, stats_version) values ('t1', 1, 'c', 1, 0, 1, 3, '{\"a\":1}', 1)",
    );
    sqlite.run('commit');
    const before = sqlite.query('select * from tank_versions').all();
    expect(
      sqlite
        .query("select name from pragma_index_list('tank_versions') where name like '%stats%'")
        .all(),
    ).toEqual([]);

    migrateDatabase(connection);

    expect(sqlite.query('select * from tank_versions').all()).toEqual(before);
    expect(
      sqlite
        .query("select name from pragma_index_list('tank_versions') where name like '%stats%'")
        .all(),
    ).toEqual([{ name: 'tank_versions_stats_version_idx' }]);
    expect(hasStaleStats(connection, 2)).toBe(true);
    expect(hasStaleStats(connection, 1)).toBe(false);
    // The look is made by the index, not by reading the table.
    const plan = sqlite
      .query<{ detail: string }, []>(
        'explain query plan select 1 from tank_versions where stats_version < 2 limit 1',
      )
      .all()
      .map((row) => row.detail)
      .join(' ');
    expect(plan).toContain('tank_versions_stats_version_idx');
  });
});
