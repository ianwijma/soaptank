import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { openDatabase } from '../src/db';
import { JOBS, isJobName } from '../src/jobs';
import {
  PURGE_RETRY_BASE_MS,
  PURGE_RETRY_BATCH,
  PURGE_RETRY_CAP_MS,
  PURGE_RETRY_MAX_ATTEMPTS,
  purgeRetryDelay,
  recordPurgeFailure,
  recordingPurge,
  retryFailedPurges,
} from '../src/jobs/purge-retry';
import { migrateDatabase } from '../src/migrate';
import { setMonitoringForTests, type ErrorReport } from '../src/monitoring';
import { purgeQuietly, type CachePurge } from '../src/purge';
import { purgeFailures } from '../src/schema';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { startSession } from '../src/sessions';
import { NOW, TEST_AUTH, addTank, addUser, throwawayDatabase, throwawayDirectory } from './helpers';

/**
 * A failed purge is retried by a job and reported (docs/backend-security.md, section 7).
 */

const ENTRY = join(import.meta.dir, '..', 'src', 'index.ts');
const MINUTE = 60_000;

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

/** Captures what is logged and reported, and gives a database that is closed with the test. */
function setup() {
  const connection = throwawayDatabase();
  cleanups.push(() => connection.close());
  const lines: Record<string, unknown>[] = [];
  const reports: ErrorReport[] = [];
  cleanups.push(
    setMonitoringForTests({
      sink: {
        out: (line) => lines.push(JSON.parse(line)),
        err: (line) => lines.push(JSON.parse(line)),
      },
      reporter: { report: (report) => reports.push(report) },
    }),
  );
  return { connection, lines, reports };
}

/** A cache that the test makes work or fail, and that remembers what it was asked. */
function fakeCache() {
  const calls: (readonly string[])[] = [];
  const cache = {
    works: false,
    purge: async (paths: readonly string[]) => {
      calls.push(paths);
      if (!cache.works) throw new Error('Cloudflare refused the purge (500)');
    },
  };
  return { cache, calls };
}

const rows = (connection: Pick<Connection, 'db'>) =>
  connection.db.select().from(purgeFailures).all();

describe('a failed purge is written down', () => {
  test('purgeQuietly on a recording cache keeps the paths and the time of the first retry, and reports it', async () => {
    const { connection, reports } = setup();
    const { cache } = fakeCache();
    const recording = recordingPurge(connection, cache, () => NOW);
    expect(await purgeQuietly(recording, ['/tanks/a', '/packs'])).toBe(false);
    expect(rows(connection)).toEqual([
      {
        id: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
        paths: JSON.stringify(['/tanks/a', '/packs']),
        failedAt: NOW,
        attempts: 0,
        nextAttemptAt: NOW + PURGE_RETRY_BASE_MS,
      },
    ]);
    expect(reports.map((r) => r.event)).toEqual(['cache_purge_failed']);
  });

  test('a purge that works is not written down', async () => {
    const { connection, reports } = setup();
    const { cache } = fakeCache();
    cache.works = true;
    expect(
      await purgeQuietly(
        recordingPurge(connection, cache, () => NOW),
        ['/tanks/a'],
      ),
    ).toBe(true);
    expect(rows(connection)).toEqual([]);
    expect(reports).toEqual([]);
  });

  test('a purge that takes too long is a failed purge: it is written down too', async () => {
    const { connection } = setup();
    const slow: CachePurge = { purge: () => new Promise(() => {}) };
    const recording = recordingPurge(connection, slow, () => NOW);
    expect(await purgeQuietly(recording, ['/tanks/slow'], 20)).toBe(false);
    expect(rows(connection).map((row) => row.paths)).toEqual([JSON.stringify(['/tanks/slow'])]);
  });

  test('every failure is a row of its own, also for the same paths; a path twice in one purge is kept once', async () => {
    const { connection } = setup();
    recordPurgeFailure(connection, ['/tanks/a', '/tanks/a', '/packs'], NOW);
    recordPurgeFailure(connection, ['/tanks/a', '/packs'], NOW + 1000);
    recordPurgeFailure(connection, ['/tanks/b'], NOW + 2000);
    expect(rows(connection).map((row) => [row.paths, row.failedAt])).toEqual([
      [JSON.stringify(['/tanks/a', '/packs']), NOW],
      [JSON.stringify(['/tanks/a', '/packs']), NOW + 1000],
      [JSON.stringify(['/tanks/b']), NOW + 2000],
    ]);
  });

  test('a recorder that cannot write does not fail the answer: it is reported and the purge is still false', async () => {
    const { connection, reports } = setup();
    const { cache } = fakeCache();
    const recording = recordingPurge(connection, cache, () => NOW);
    connection.sqlite.run('drop table purge_failures');
    expect(await purgeQuietly(recording, ['/tanks/a'])).toBe(false);
    expect(reports.map((r) => r.event)).toEqual(['cache_purge_failed', 'cache_purge_not_recorded']);
  });

  test('an account deletion with the cache down leaves a retry behind (the real route)', async () => {
    const { connection } = setup();
    const { cache } = fakeCache();
    const user = addUser(connection);
    const tank = addTank(connection, user);
    const { id } = startSession(connection, user, true, NOW);
    const app = createApp(connection, {
      now: () => NOW,
      auth: TEST_AUTH,
      purge: recordingPurge(connection, cache, () => NOW),
    });
    const response = await app.request('/me/delete-account', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: TEST_AUTH.gameOrigin,
        Cookie: `${SESSION_COOKIE_FULL_NAME}=${id}`,
      },
      body: '{}',
    });
    // The deletion itself is made and answered, whatever the cache does.
    expect(response.status).toBe(200);
    const [row] = rows(connection);
    expect(JSON.parse(row!.paths)).toContain(`/tanks/${tank}`);
    expect(JSON.parse(row!.paths)).toContain(`/publishers/${user}`);
  });
});

describe('the backoff', () => {
  test('doubles from the base to the cap and never goes past it', () => {
    expect(purgeRetryDelay(1)).toBe(PURGE_RETRY_BASE_MS);
    expect(purgeRetryDelay(2)).toBe(2 * PURGE_RETRY_BASE_MS);
    expect(purgeRetryDelay(3)).toBe(4 * PURGE_RETRY_BASE_MS);
    expect(purgeRetryDelay(50)).toBe(PURGE_RETRY_CAP_MS);
    expect(purgeRetryDelay(1_000_000)).toBe(PURGE_RETRY_CAP_MS);
    for (let n = 1; n < 20; n++)
      expect(purgeRetryDelay(n + 1)).toBeGreaterThanOrEqual(purgeRetryDelay(n));
  });
});

describe('the purge-retry job', () => {
  test('a purge that is not due yet is left alone', async () => {
    const { connection } = setup();
    const { cache, calls } = fakeCache();
    recordPurgeFailure(connection, ['/tanks/a'], NOW);
    expect(await retryFailedPurges(connection, cache, NOW + PURGE_RETRY_BASE_MS - 1)).toEqual({
      due: 0,
      purged: 0,
      failedAgain: 0,
      gaveUp: 0,
      waiting: 1,
    });
    expect(calls).toEqual([]);
  });

  test('a due purge that works is dropped, and said so at info level without a report', async () => {
    const { connection, lines, reports } = setup();
    const { cache, calls } = fakeCache();
    cache.works = true;
    recordPurgeFailure(connection, ['/tanks/a', '/packs'], NOW);
    const result = await retryFailedPurges(connection, cache, NOW + PURGE_RETRY_BASE_MS);
    expect(result).toEqual({ due: 1, purged: 1, failedAgain: 0, gaveUp: 0, waiting: 0 });
    expect(calls).toEqual([['/tanks/a', '/packs']]);
    expect(rows(connection)).toEqual([]);
    expect(lines).toMatchObject([
      { level: 'info', event: 'cache_purge_retried', paths: 2, attempt: 1 },
    ]);
    expect(reports).toEqual([]);
  });

  test('a retry that fails again is reported, stays, does not make a second row and waits twice as long', async () => {
    const { connection, reports } = setup();
    const { cache, calls } = fakeCache();
    // Through the real path: failed once, recorded by the wrapper.
    await purgeQuietly(
      recordingPurge(connection, cache, () => NOW),
      ['/tanks/a'],
    );
    reports.length = 0;
    const first = NOW + PURGE_RETRY_BASE_MS;
    expect(await retryFailedPurges(connection, cache, first)).toEqual({
      due: 1,
      purged: 0,
      failedAgain: 1,
      gaveUp: 0,
      waiting: 1,
    });
    expect(calls.length).toBe(2);
    expect(reports).toMatchObject([{ event: 'cache_purge_failed', paths: 1, attempt: 1 }]);
    const [row] = rows(connection);
    expect(rows(connection).length).toBe(1);
    expect(row).toMatchObject({ attempts: 1, nextAttemptAt: first + 2 * PURGE_RETRY_BASE_MS });
    // Not due a moment before; due at the time.
    expect((await retryFailedPurges(connection, cache, row!.nextAttemptAt - 1)).due).toBe(0);
    cache.works = true;
    expect(await retryFailedPurges(connection, cache, row!.nextAttemptAt)).toMatchObject({
      purged: 1,
      waiting: 0,
    });
  });

  test('every try fails: reported each time, waits grow to the cap, and after the last the purge is given up on', async () => {
    const { connection, reports } = setup();
    const { cache, calls } = fakeCache();
    recordPurgeFailure(connection, ['/tanks/a'], NOW);
    let at = NOW;
    const waits: number[] = [];
    for (let attempt = 1; attempt <= PURGE_RETRY_MAX_ATTEMPTS; attempt++) {
      const [row] = rows(connection);
      at = row!.nextAttemptAt;
      const result = await retryFailedPurges(connection, cache, at);
      expect(result.due).toBe(1);
      const after = rows(connection)[0];
      if (attempt < PURGE_RETRY_MAX_ATTEMPTS) {
        expect(result).toMatchObject({ failedAgain: 1, gaveUp: 0, waiting: 1 });
        waits.push(after!.nextAttemptAt - at);
      } else {
        expect(result).toMatchObject({ failedAgain: 0, gaveUp: 1, waiting: 0 });
        expect(after).toBeUndefined();
      }
    }
    expect(calls.length).toBe(PURGE_RETRY_MAX_ATTEMPTS);
    // 2, 4, 8, … minutes, bounded by the cap.
    expect(waits).toEqual(
      Array.from({ length: PURGE_RETRY_MAX_ATTEMPTS - 1 }, (_, i) => purgeRetryDelay(i + 2)),
    );
    expect(Math.max(...waits)).toBeLessThanOrEqual(PURGE_RETRY_CAP_MS);
    expect(reports.filter((r) => r.event === 'cache_purge_failed').length).toBe(
      PURGE_RETRY_MAX_ATTEMPTS,
    );
    expect(reports.filter((r) => r.event === 'cache_purge_given_up')).toMatchObject([
      { paths: 1, attempts: PURGE_RETRY_MAX_ATTEMPTS },
    ]);
    // Nothing is retried after it was given up on.
    expect(await retryFailedPurges(connection, cache, at + 24 * 60 * MINUTE)).toMatchObject({
      due: 0,
    });
    expect(calls.length).toBe(PURGE_RETRY_MAX_ATTEMPTS);
  });

  test('the retry that times out counts as a failed retry', async () => {
    const { connection } = setup();
    recordPurgeFailure(connection, ['/tanks/a'], NOW);
    const slow: CachePurge = { purge: () => new Promise(() => {}) };
    const result = await retryFailedPurges(connection, slow, NOW + PURGE_RETRY_BASE_MS, 20);
    expect(result).toMatchObject({ due: 1, failedAgain: 1 });
  });

  test('one run takes at most one batch, oldest first, and the rest wait for the next run', async () => {
    const { connection } = setup();
    const { cache, calls } = fakeCache();
    cache.works = true;
    for (let i = 0; i < PURGE_RETRY_BATCH + 10; i++)
      recordPurgeFailure(connection, [`/tanks/t${i}`], NOW + i);
    const late = NOW + PURGE_RETRY_BASE_MS + 1000;
    const first = await retryFailedPurges(connection, cache, late);
    expect(first).toMatchObject({ due: PURGE_RETRY_BATCH, purged: PURGE_RETRY_BATCH, waiting: 10 });
    expect(calls[0]).toEqual(['/tanks/t0']);
    expect(calls.length).toBe(PURGE_RETRY_BATCH);
    expect(await retryFailedPurges(connection, cache, late)).toMatchObject({
      due: 10,
      purged: 10,
      waiting: 0,
    });
  });

  test('a row this program could not have written is dropped and reported, not retried for ever', async () => {
    const { connection, reports } = setup();
    const { cache, calls } = fakeCache();
    connection.db
      .insert(purgeFailures)
      .values({ id: 'x', paths: 'not json', failedAt: NOW, attempts: 0, nextAttemptAt: NOW })
      .run();
    expect(await retryFailedPurges(connection, cache, NOW)).toMatchObject({ due: 1, gaveUp: 1 });
    expect(rows(connection)).toEqual([]);
    expect(calls).toEqual([]);
    expect(reports.map((r) => r.event)).toEqual(['cache_purge_given_up']);
  });

  test('with no Cloudflare purge: nothing waiting is fine, something waiting is a failure of the job', async () => {
    const { connection } = setup();
    expect(await retryFailedPurges(connection, null, NOW)).toEqual({
      due: 0,
      purged: 0,
      failedAgain: 0,
      gaveUp: 0,
      waiting: 0,
    });
    recordPurgeFailure(connection, ['/tanks/a'], NOW);
    await expect(retryFailedPurges(connection, null, NOW)).rejects.toThrow(/not set up/);
    expect(rows(connection).length).toBe(1);
  });

  test('purge-retry is a job of the program, and gets the purge it is handed', async () => {
    expect(isJobName('purge-retry')).toBe(true);
    const { connection } = setup();
    const { cache, calls } = fakeCache();
    cache.works = true;
    recordPurgeFailure(connection, ['/tanks/a'], NOW);
    const result = await JOBS['purge-retry']!({
      connection,
      now: NOW + PURGE_RETRY_BASE_MS,
      purge: cache,
    });
    expect(result).toMatchObject({ purged: 1 });
    expect(calls).toEqual([['/tanks/a']]);
  });
});

describe('a restart between the failure and the retry', () => {
  // The same file opened again by this process (the real restart is the process tests below).
  test('the failure is in the data file: a connection opened on it afterwards retries it', async () => {
    const { reports } = setup();
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const file = join(dir.path, 'soaptank.sqlite');
    const { cache } = fakeCache();

    // The program that served: a purge fails, and the program stops.
    const before = openDatabase(file);
    migrateDatabase(before);
    await purgeQuietly(
      recordingPurge(before, cache, () => NOW),
      ['/tanks/gone', '/publishers/p'],
    );
    before.close();

    // The next start: nothing in memory, the row is read from the file.
    const after = openDatabase(file);
    cleanups.push(() => after.close());
    migrateDatabase(after);
    expect(rows(after).map((row) => JSON.parse(row.paths))).toEqual([
      ['/tanks/gone', '/publishers/p'],
    ]);
    const retry = fakeCache();
    retry.cache.works = true;
    expect(await retryFailedPurges(after, retry.cache, NOW + PURGE_RETRY_BASE_MS)).toMatchObject({
      purged: 1,
      waiting: 0,
    });
    expect(retry.calls).toEqual([['/tanks/gone', '/publishers/p']]);
    expect(reports.map((r) => r.event)).toEqual(['cache_purge_failed']);
  });

  test('the program runs the job on a data file: one line of JSON when nothing waits, a failed job when a purge waits and nothing can purge it', async () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const file = join(dir.path, 'soaptank.sqlite');
    const run = async () => {
      const child = Bun.spawn(['bun', ENTRY, 'purge-retry'], {
        env: { ...process.env, DATABASE_PATH: file, NODE_ENV: 'test' },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [code, out, err] = [
        await child.exited,
        await new Response(child.stdout).text(),
        await new Response(child.stderr).text(),
      ];
      return { code, out, err };
    };

    const empty = await run();
    expect(empty.code).toBe(0);
    expect(JSON.parse(empty.out.trim())).toEqual({
      due: 0,
      purged: 0,
      failedAgain: 0,
      gaveUp: 0,
      waiting: 0,
    });

    const connection = openDatabase(file);
    recordPurgeFailure(connection, ['/tanks/a'], NOW);
    connection.close();
    const stuck = await run();
    expect(stuck.code).toBe(1);
    expect(JSON.parse(stuck.err.trim().split('\n').pop()!)).toMatchObject({
      level: 'error',
      event: 'job_failed',
      job: 'purge-retry',
    });
  });

  /**
   * The program as a process, with the API's whole environment, Cloudflare answered by a fixture and
   * the error-report hook pointed at a receiver of this test. The failure is written by this
   * process and the job runs in another one: a real restart in between.
   */
  async function runJob(file: string, cloudflare: 'up' | 'down', reportUrl: string) {
    const child = Bun.spawn(
      [
        'bun',
        '--preload',
        join(import.meta.dir, 'fake-cloudflare-preload.ts'),
        ENTRY,
        'purge-retry',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_PATH: file,
          FAKE_CLOUDFLARE: cloudflare,
          SOAPTANK_GAME_ORIGIN: TEST_AUTH.gameOrigin,
          SOAPTANK_API_ORIGIN: TEST_AUTH.apiOrigin,
          SOAPTANK_DISCORD_CLIENT_ID: TEST_AUTH.discordClientId,
          SOAPTANK_DISCORD_CLIENT_SECRET: TEST_AUTH.discordClientSecret,
          SOAPTANK_OWNER_DISCORD_ID: TEST_AUTH.ownerDiscordId,
          SOAPTANK_BEHIND_CLOUDFLARE: 'false',
          SOAPTANK_CLOUDFLARE_ZONE_ID: '0123456789abcdef0123456789abcdef',
          SOAPTANK_CLOUDFLARE_PURGE_TOKEN: 'a-fake-purge-token',
          SOAPTANK_ERROR_REPORT_URL: reportUrl,
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );
    const [code, out, err] = [
      await child.exited,
      await new Response(child.stdout).text(),
      await new Response(child.stderr).text(),
    ];
    return { code, out, err };
  }

  /** The job's result is the last line of the output (a retry that worked wrote an info line first). */
  const resultOf = (out: string) => JSON.parse(out.trim().split('\n').pop()!);

  function receiver() {
    const received: Record<string, unknown>[] = [];
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: async (request) => {
        received.push((await request.json()) as Record<string, unknown>);
        return new Response('ok');
      },
    });
    cleanups.push(() => void server.stop(true));
    return { received, url: `http://127.0.0.1:${server.port}/` };
  }

  /** A data file with one failed purge in it, written and closed by this process. */
  function fileWithFailure(attempts = 0) {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const file = join(dir.path, 'soaptank.sqlite');
    const connection = openDatabase(file);
    migrateDatabase(connection);
    // Long ago, so the retry is due whatever the clock of the machine says.
    recordPurgeFailure(connection, ['/tanks/gone', '/packs'], 1000);
    if (attempts > 0) connection.sqlite.run('update purge_failures set attempts = ?', [attempts]);
    connection.close();
    return file;
  }
  const rowsOf = (file: string) => {
    const connection = openDatabase(file);
    try {
      return rows(connection);
    } finally {
      connection.close();
    }
  };

  test('a new process finds the failure in the file and purges it: the row is gone, one line of JSON', async () => {
    const file = fileWithFailure();
    const { received, url } = receiver();
    const run = await runJob(file, 'up', url);
    expect(run.code).toBe(0);
    expect(resultOf(run.out)).toEqual({
      due: 1,
      purged: 1,
      failedAgain: 0,
      gaveUp: 0,
      waiting: 0,
    });
    expect(rowsOf(file)).toEqual([]);
    expect(received).toEqual([]);
    expect(run.out + run.err).not.toContain('a-fake-purge-token');
  });

  test('Cloudflare still down: the failed retry reaches the error-report hook before the job exits, and the row waits longer', async () => {
    const file = fileWithFailure();
    const { received, url } = receiver();
    const run = await runJob(file, 'down', url);
    expect(run.code).toBe(0);
    expect(resultOf(run.out)).toMatchObject({ due: 1, failedAgain: 1, waiting: 1 });
    expect(received).toMatchObject([{ event: 'cache_purge_failed', paths: 2, attempt: 1 }]);
    const [row] = rowsOf(file);
    expect(row).toMatchObject({ attempts: 1 });
    expect(JSON.stringify(received)).not.toContain('a-fake-purge-token');
  });

  test('the last retry fails: the purge is given up on and that reaches the hook too', async () => {
    const file = fileWithFailure(PURGE_RETRY_MAX_ATTEMPTS - 1);
    const { received, url } = receiver();
    const run = await runJob(file, 'down', url);
    expect(run.code).toBe(0);
    expect(resultOf(run.out)).toMatchObject({ due: 1, gaveUp: 1, waiting: 0 });
    expect(received.map((report) => report.event).sort()).toEqual([
      'cache_purge_failed',
      'cache_purge_given_up',
    ]);
    expect(rowsOf(file)).toEqual([]);
  });
});
