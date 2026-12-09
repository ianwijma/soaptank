import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import {
  REPORTS_PER_MINUTE,
  logEvent,
  reportError,
  setMonitoringForTests,
  webhookErrorReporter,
  type ErrorReport,
} from '../src/monitoring';
import { throwawayDatabase } from './helpers';

/**
 * "Every `error` line is also posted" to the error-report hook (docs/deployment.md, "Monitoring"):
 * done in `logEvent`, the one place that writes a line, so no call site (`healthz_failed` was the
 * one that was missed) can forget it.
 */

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function watch(reporter?: { report(report: ErrorReport): void }) {
  const lines: Record<string, unknown>[] = [];
  const reports: ErrorReport[] = [];
  cleanups.push(
    setMonitoringForTests({
      sink: {
        out: (line) => lines.push(JSON.parse(line)),
        err: (line) => lines.push(JSON.parse(line)),
      },
      reporter: reporter ?? { report: (report) => reports.push(report) },
    }),
  );
  return { lines, reports };
}

function database() {
  const connection = throwawayDatabase();
  cleanups.push(() => connection.close());
  return connection;
}

describe('every error line reaches the reporter', () => {
  test('logEvent hands an error line on as it wrote it, and no info or warn line', () => {
    const { lines, reports } = watch();
    const written = logEvent('error', 'anything', { n: 1 });
    logEvent('warn', 'not_an_error');
    logEvent('info', 'not_an_error_either');
    expect(reports).toEqual([written]);
    expect(lines.map((line) => line.level)).toEqual(['error', 'warn', 'info']);
    expect(reports[0]).toMatchObject({ level: 'error', event: 'anything', n: 1 });
  });

  test('reportError still reports exactly once (it is an error line like any other)', () => {
    const { reports } = watch();
    reportError('request_failed', new Error('boom'), { path: '/x' });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ event: 'request_failed', path: '/x', message: 'boom' });
  });

  test('healthz_failed reaches the reporter once per change; healthz_recovered (info) does not', async () => {
    const { reports } = watch();
    const connection = database();
    const app = createApp(connection);
    const probe = async () => (await app.request('/healthz')).status;
    connection.sqlite.run("insert into __drizzle_migrations (hash, created_at) values ('new', 1)");
    expect([await probe(), await probe(), await probe()]).toEqual([503, 503, 503]);
    expect(reports).toMatchObject([
      { level: 'error', event: 'healthz_failed', problem: expect.stringMatching(/migrations/) },
    ]);
    connection.sqlite.run("delete from __drizzle_migrations where hash = 'new'");
    expect(await probe()).toBe(200);
    expect(reports).toHaveLength(1);
    // Failing again is a new change: a new report.
    connection.sqlite.run("insert into __drizzle_migrations (hash, created_at) values ('new', 1)");
    expect(await probe()).toBe(503);
    expect(reports.map((report) => report.event)).toEqual(['healthz_failed', 'healthz_failed']);
  });
});

describe('no loop when the reporter itself fails', () => {
  test('an error line that the reporter writes while it works is logged and not handed on again', () => {
    let calls = 0;
    const { lines } = watch({
      report: () => {
        calls += 1;
        logEvent('error', 'from_the_reporter');
      },
    });
    logEvent('error', 'first');
    expect(calls).toBe(1);
    expect(lines.map((line) => line.event)).toEqual(['first', 'from_the_reporter']);
    // And it can report again afterwards: the guard is not left on.
    logEvent('error', 'second');
    expect(calls).toBe(2);
  });

  test('a reporter that throws does not stop the line, nor the program', () => {
    const { lines } = watch({
      report: () => {
        throw new Error('tracker bug');
      },
    });
    expect(() => logEvent('error', 'still_written')).not.toThrow();
    expect(lines.map((line) => line.event)).toEqual(['still_written']);
  });

  test('a sink that cannot write still lets the line reach the reporter, and reportError never throws', () => {
    const reports: ErrorReport[] = [];
    cleanups.push(
      setMonitoringForTests({
        sink: {
          out: () => {},
          err: () => {
            throw new Error('disk full');
          },
        },
        reporter: { report: (report) => reports.push(report) },
      }),
    );
    expect(() => logEvent('error', 'lost_to_the_log')).toThrow(/disk full/);
    expect(reports.map((report) => report.event)).toEqual(['lost_to_the_log']);
    expect(() => reportError('failure', new Error('x'))).not.toThrow();
    expect(reports).toHaveLength(2);
  });

  test('the real hook against a tracker that is down: one failed post is one warn line, and no new report', async () => {
    const posted: string[] = [];
    const fetcher = (async (_url: string, init: RequestInit) => {
      posted.push(init.body as string);
      throw new Error('connection refused');
    }) as unknown as typeof fetch;
    const hook = webhookErrorReporter({ url: 'https://t.example/in', fetcher });
    const { lines } = watch(hook);
    const connection = database();
    const app = createApp(connection);
    connection.sqlite.run("insert into __drizzle_migrations (hash, created_at) values ('new', 1)");
    await app.request('/healthz');
    await hook.flush!();
    expect(posted).toHaveLength(1);
    expect(JSON.parse(posted[0]!)).toMatchObject({ event: 'healthz_failed' });
    const events = lines.map((line) => [line.level, line.event]);
    expect(events).toContainEqual(['error', 'healthz_failed']);
    expect(events).toContainEqual(['warn', 'error_report_failed']);
    // Nothing the hook wrote is an error line, so nothing was posted a second time.
    expect(lines.filter((line) => line.level === 'error')).toHaveLength(1);
  });
});

describe('a health that keeps failing does not flood the hook', () => {
  test('a state that flips on every probe is posted at most REPORTS_PER_MINUTE a minute, the next post says how many were left out', async () => {
    const bodies: Record<string, unknown>[] = [];
    let clock = 1_000;
    const hook = webhookErrorReporter({
      url: 'https://t.example/in',
      now: () => clock,
      fetcher: (async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(init.body as string));
        return new Response('');
      }) as unknown as typeof fetch,
    });
    const { lines } = watch(hook);
    const connection = database();
    const app = createApp(connection);
    const flips = REPORTS_PER_MINUTE + 20;
    for (let i = 0; i < flips; i++) {
      connection.sqlite.run(
        "insert into __drizzle_migrations (hash, created_at) values ('new', 1)",
      );
      await app.request('/healthz');
      connection.sqlite.run("delete from __drizzle_migrations where hash = 'new'");
      await app.request('/healthz');
    }
    await hook.flush!();
    // The log has every failure; the hook got the limit and no more.
    expect(lines.filter((line) => line.event === 'healthz_failed')).toHaveLength(flips);
    expect(bodies).toHaveLength(REPORTS_PER_MINUTE);
    // The next minute's first post says how many were left out.
    clock += 61_000;
    connection.sqlite.run("insert into __drizzle_migrations (hash, created_at) values ('new', 1)");
    await app.request('/healthz');
    await hook.flush!();
    expect(bodies).toHaveLength(REPORTS_PER_MINUTE + 1);
    expect(bodies[REPORTS_PER_MINUTE]).toMatchObject({ event: 'healthz_failed', leftOut: 20 });
  });
});
