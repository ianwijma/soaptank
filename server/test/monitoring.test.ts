import { afterEach, describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../src/app';
import { readConfig } from '../src/config';
import type { Connection } from '../src/db';
import { databaseHealth } from '../src/health';
import {
  MAX_STACK_CHARS,
  REPORTS_PER_MINUTE,
  describeError,
  logEvent,
  noErrorReport,
  reportError,
  setMonitoringForTests,
  webhookErrorReporter,
  type ErrorReport,
} from '../src/monitoring';
import { throwawayDatabase, throwawayDirectory } from './helpers';

const ENTRY = join(import.meta.dir, '..', 'src', 'index.ts');

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

/** Captures what the program logs and reports, for the length of one test. */
function watch() {
  const out: string[] = [];
  const err: string[] = [];
  const all: string[] = [];
  const reports: ErrorReport[] = [];
  cleanups.push(
    setMonitoringForTests({
      sink: {
        out: (l) => (out.push(l), all.push(l)),
        err: (l) => (err.push(l), all.push(l)),
      },
      reporter: { report: (r) => reports.push(r) },
    }),
  );
  return { out, err, reports, lines: () => all.map((l) => JSON.parse(l)) };
}

function database(): Connection {
  const connection = throwawayDatabase();
  cleanups.push(() => {
    try {
      connection.close();
    } catch {
      // Closed by the test.
    }
  });
  return connection;
}

describe('structured logs', () => {
  test('one JSON object per line: time, level, event and the fields; errors on the error output', () => {
    const { out, err } = watch();
    logEvent('info', 'listening', { host: '0.0.0.0', port: 8080 });
    logEvent('error', 'something', { n: 1 });
    expect(out).toHaveLength(1);
    expect(err).toHaveLength(1);
    expect(JSON.parse(out[0]!)).toMatchObject({ level: 'info', event: 'listening', port: 8080 });
    expect(JSON.parse(err[0]!)).toMatchObject({ level: 'error', event: 'something', n: 1 });
    expect(new Date(JSON.parse(out[0]!).time).toISOString()).toBe(JSON.parse(out[0]!).time);
    expect(out[0]).not.toContain('\n');
  });

  test('an error is described by name, message and a stack of a bounded size', () => {
    const long = new Error('x'.repeat(10_000));
    const described = describeError(long);
    expect(described.name).toBe('Error');
    expect(described.message.length).toBeLessThan(600);
    expect(described.stack!.length).toBeLessThanOrEqual(MAX_STACK_CHARS + 1);
    expect(describeError('plain text')).toEqual({ name: 'NonError', message: 'plain text' });
  });

  test('reportError logs the failure and hands the same line to the reporter', () => {
    const { err, reports } = watch();
    reportError('request_failed', new TypeError('bad'), { method: 'GET', path: '/tanks' });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      level: 'error',
      event: 'request_failed',
      name: 'TypeError',
      message: 'bad',
      method: 'GET',
      path: '/tanks',
    });
    expect(JSON.parse(err[0]!)).toEqual(reports[0]!);
  });

  test('a broken reporter or sink never turns one failure into two', () => {
    cleanups.push(
      setMonitoringForTests({
        sink: {
          out: () => {
            throw new Error('sink');
          },
          err: () => {
            throw new Error('sink');
          },
        },
        reporter: {
          report: () => {
            throw new Error('reporter');
          },
        },
      }),
    );
    expect(() => reportError('x', new Error('y'))).not.toThrow();
  });

  test('the default reporter does nothing', () => {
    expect(() => noErrorReport.report({ time: '', level: 'error', event: 'x' })).not.toThrow();
  });
});

describe('a failure inside a request', () => {
  test('is logged with the method and path only, and the answer shows nothing of it', async () => {
    const { err, reports } = watch();
    const connection = database();
    const app = createApp(connection);
    app.get('/boom/:id', () => {
      throw new Error('secret detail');
    });
    const response = await app.request('/boom/abc?code=QUERYSECRET&state=S', {
      headers: { Cookie: 'session=COOKIESECRET', 'CF-Connecting-IP': '203.0.113.9' },
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'internal' });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      event: 'request_failed',
      method: 'GET',
      path: '/boom/abc',
      message: 'secret detail',
    });
    // Nothing from the request but the method and path: no query, no cookie, no address.
    for (const line of [...err, JSON.stringify(reports)])
      for (const value of ['QUERYSECRET', 'COOKIESECRET', '203.0.113.9', 'state=S'])
        expect(line).not.toContain(value);
  });
});

describe('the error-report hook', () => {
  test('posts the report as JSON, with the token when there is one', async () => {
    watch();
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('ok');
    }) as unknown as typeof fetch;
    const reporter = webhookErrorReporter({
      url: 'http://tracker.monitoring.svc:8000/in',
      token: 'tok',
      fetcher,
    });
    reporter.report({ time: 't', level: 'error', event: 'request_failed', path: '/x' });
    await reporter.flush!();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://tracker.monitoring.svc:8000/in');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer tok',
    });
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ event: 'request_failed' });
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  test('sends no Authorization header without a token', async () => {
    watch();
    let headers: Record<string, string> = {};
    const reporter = webhookErrorReporter({
      url: 'https://t.example/in',
      fetcher: (async (_u: string, init: RequestInit) => {
        headers = init.headers as Record<string, string>;
        return new Response('');
      }) as unknown as typeof fetch,
    });
    reporter.report({ time: 't', level: 'error', event: 'e' });
    await reporter.flush!();
    expect(headers.Authorization).toBeUndefined();
  });

  test('at most so many a minute; the next report says how many were left out', async () => {
    watch();
    const bodies: Record<string, unknown>[] = [];
    let clock = 1_000;
    const reporter = webhookErrorReporter({
      url: 'https://t.example/in',
      now: () => clock,
      fetcher: (async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(init.body as string));
        return new Response('');
      }) as unknown as typeof fetch,
    });
    for (let i = 0; i < REPORTS_PER_MINUTE + 5; i++)
      reporter.report({ time: 't', level: 'error', event: 'again' });
    await reporter.flush!();
    expect(bodies).toHaveLength(REPORTS_PER_MINUTE);
    clock += 60_000;
    reporter.report({ time: 't', level: 'error', event: 'later' });
    await reporter.flush!();
    expect(bodies).toHaveLength(REPORTS_PER_MINUTE + 1);
    expect(bodies[bodies.length - 1]).toMatchObject({ event: 'later', leftOut: 5 });
  });

  test('a receiver that fails or refuses is a warning in the log, never a thrown error', async () => {
    const { out, err } = watch();
    const refusing = webhookErrorReporter({
      url: 'https://t.example/in',
      fetcher: (async () => new Response('no', { status: 500 })) as unknown as typeof fetch,
    });
    refusing.report({ time: 't', level: 'error', event: 'e' });
    await refusing.flush!();
    const failing = webhookErrorReporter({
      url: 'https://t.example/in',
      fetcher: (async () => {
        throw new Error('connection refused');
      }) as unknown as typeof fetch,
    });
    failing.report({ time: 't', level: 'error', event: 'e' });
    await failing.flush!();
    const events = out.map((l) => JSON.parse(l));
    expect(events).toMatchObject([
      { level: 'warn', event: 'error_report_refused', status: 500 },
      { level: 'warn', event: 'error_report_failed', name: 'Error' },
    ]);
    expect(err).toEqual([]);
  });

  test('a failed post never writes its message to the log: a header error of fetch names the token', async () => {
    const { out } = watch();
    const reporter = webhookErrorReporter({
      url: 'https://t.example/in',
      token: 'super-secret-token',
      fetcher: (async () => {
        throw new TypeError(
          "Header 'Authorization' has invalid value: 'Bearer super-secret-token'",
        );
      }) as unknown as typeof fetch,
    });
    reporter.report({ time: 't', level: 'error', event: 'e' });
    await reporter.flush!();
    expect(out).toHaveLength(1);
    expect(out.join('\n')).not.toContain('super-secret-token');
    expect(JSON.parse(out[0]!)).toMatchObject({ event: 'error_report_failed', name: 'TypeError' });
  });

  test('a log sink that throws while a post fails is not an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', listener);
    const restore = setMonitoringForTests({
      sink: {
        out: () => {
          throw new Error('disk full');
        },
        err: () => {},
      },
    });
    try {
      const reporter = webhookErrorReporter({
        url: 'https://t.example/in',
        fetcher: (async () => {
          throw new Error('down');
        }) as unknown as typeof fetch,
      });
      reporter.report({ time: 't', level: 'error', event: 'e' });
      await reporter.flush!();
      await Bun.sleep(10);
    } finally {
      restore();
      process.off('unhandledRejection', listener);
    }
    expect(unhandled).toEqual([]);
  });

  test('the minute is a minute: 59.999 seconds later is the same one, and a clock set back starts a new one', async () => {
    watch();
    const bodies: unknown[] = [];
    let clock = 1_000_000;
    const reporter = webhookErrorReporter({
      url: 'https://t.example/in',
      now: () => clock,
      fetcher: (async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(init.body as string));
        return new Response('');
      }) as unknown as typeof fetch,
    });
    const burst = async () => {
      for (let i = 0; i < REPORTS_PER_MINUTE; i++)
        reporter.report({ time: 't', level: 'error', event: 'e' });
      await reporter.flush!();
    };
    await burst();
    expect(bodies).toHaveLength(REPORTS_PER_MINUTE);
    clock += 59_999;
    reporter.report({ time: 't', level: 'error', event: 'early' });
    await reporter.flush!();
    expect(bodies).toHaveLength(REPORTS_PER_MINUTE);
    // An hour back: not stuck until the clock catches up.
    clock -= 3_600_000;
    reporter.report({ time: 't', level: 'error', event: 'after-the-step' });
    await reporter.flush!();
    expect(bodies).toHaveLength(REPORTS_PER_MINUTE + 1);
    expect(bodies[bodies.length - 1]).toMatchObject({ event: 'after-the-step', leftOut: 1 });
  });
});

describe('the configuration of the hook', () => {
  test('is off by default, and an empty value is off', () => {
    expect(readConfig({}).errorReport).toBeUndefined();
    expect(readConfig({ SOAPTANK_ERROR_REPORT_URL: '  ' }).errorReport).toBeUndefined();
  });

  test('an http or https address, with an optional token', () => {
    expect(
      readConfig({ SOAPTANK_ERROR_REPORT_URL: 'http://glitchtip.svc:8000/in' }).errorReport,
    ).toEqual({
      url: 'http://glitchtip.svc:8000/in',
    });
    expect(
      readConfig({
        SOAPTANK_ERROR_REPORT_URL: 'https://t.example/in',
        SOAPTANK_ERROR_REPORT_TOKEN: 'tok',
      }).errorReport,
    ).toEqual({ url: 'https://t.example/in', token: 'tok' });
  });

  test('refuses anything else, and never repeats the value in the message', () => {
    for (const bad of ['not a url', 'ftp://t.example/in', 'https://user:pw@t.example/in']) {
      let message = '';
      try {
        readConfig({ SOAPTANK_ERROR_REPORT_URL: bad });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message, bad).toMatch(/SOAPTANK_ERROR_REPORT_URL/);
      expect(message, bad).not.toContain('pw');
      expect(message, bad).not.toContain(bad);
    }
    expect(() => readConfig({ SOAPTANK_ERROR_REPORT_TOKEN: 'tok' })).toThrow(
      /SOAPTANK_ERROR_REPORT_URL/,
    );
  });

  test('a token that is not a header value is refused, and never quoted', () => {
    for (const bad of ['has space', 'tab\there', 'line\nbreak', 'ünïcode']) {
      let message = '';
      try {
        readConfig({
          SOAPTANK_ERROR_REPORT_URL: 'https://t.example/in',
          SOAPTANK_ERROR_REPORT_TOKEN: bad,
        });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message, JSON.stringify(bad)).toMatch(/SOAPTANK_ERROR_REPORT_TOKEN/);
      expect(message, JSON.stringify(bad)).not.toContain(bad);
    }
    expect(
      readConfig({
        SOAPTANK_ERROR_REPORT_URL: 'https://t.example/in',
        SOAPTANK_ERROR_REPORT_TOKEN: 'abc.DEF-123_xyz~+/=',
      }).errorReport?.token,
    ).toBe('abc.DEF-123_xyz~+/=');
  });
});

describe('GET /healthz checks the database', () => {
  // Replaces "a healthy database: 200 ok, nothing logged". Every request is logged now, the probe's
  // too (docs/backend-security.md, section 9); what stays true is that a healthy database writes
  // no health line, and no error.
  test('a healthy database: 200 ok, the probe is logged as a request and nothing else', async () => {
    const { out, err } = watch();
    const app = createApp(database());
    expect((await app.request('/healthz')).status).toBe(200);
    expect(err).toEqual([]);
    expect(out.map((line) => JSON.parse(line))).toMatchObject([
      { level: 'info', event: 'request', method: 'GET', path: '/healthz', status: 200 },
    ]);
  });

  // Replaces "…: 503, logged once, and again on recovery": the same checks on the health lines
  // (`healthz_failed` once, `healthz_recovered` once), with the request lines of the probes left
  // out of the comparison and checked on their own.
  test('a database from another version of the program is not served: 503, logged once, and again on recovery', async () => {
    const { lines } = watch();
    const connection = database();
    const app = createApp(connection);
    connection.sqlite.run("insert into __drizzle_migrations (hash, created_at) values ('new', 1)");
    for (let i = 0; i < 3; i++) {
      const down = await app.request('/healthz');
      expect(down.status).toBe(503);
      expect(await down.text()).toBe('database unavailable');
    }
    connection.sqlite.run("delete from __drizzle_migrations where hash = 'new'");
    expect((await app.request('/healthz')).status).toBe(200);
    expect((await app.request('/healthz')).status).toBe(200);
    const all = lines();
    expect(all.filter((line) => line.event !== 'request')).toMatchObject([
      { level: 'error', event: 'healthz_failed', problem: expect.stringMatching(/migrations/) },
      { level: 'info', event: 'healthz_recovered' },
    ]);
    expect(all.filter((line) => line.event === 'request').map((line) => line.status)).toEqual([
      503, 503, 503, 200, 200,
    ]);
  });

  test('a file with no migrations table, and a database that is closed, are unhealthy', () => {
    const connection = database();
    connection.sqlite.run('drop table __drizzle_migrations');
    expect(databaseHealth(connection)).toMatchObject({ ok: false });
    connection.close();
    expect(databaseHealth(connection)).toEqual({
      ok: false,
      problem: 'the database does not answer',
    });
  });
});

describe('the program', () => {
  async function run(env: Record<string, string>, args: string[] = []) {
    const child = Bun.spawn(['bun', ENTRY, ...args], {
      env: { ...process.env, ...env },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, out, err] = [
      await child.exited,
      await new Response(child.stdout).text(),
      await new Response(child.stderr).text(),
    ];
    return { code, out, err };
  }

  test('a configuration it cannot start with is one structured error line and exit code 1', async () => {
    const { code, err } = await run({ PORT: 'abc' });
    expect(code).toBe(1);
    const line = JSON.parse(err.trim().split('\n').pop()!);
    expect(line).toMatchObject({ level: 'error', event: 'startup_failed' });
    expect(line.message).toMatch(/PORT/);
  });

  test('a data file it cannot open is reported to the receiver that is set up, then exit code 1', async () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const received: Record<string, unknown>[] = [];
    const receiver = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: async (request) => {
        received.push({ ...(await request.json()), auth: request.headers.get('authorization') });
        return new Response('ok');
      },
    });
    cleanups.push(() => void receiver.stop(true));
    const broken = join(dir.path, 'soaptank.sqlite');
    writeFileSync(broken, 'this is not a database file'.repeat(200));
    const { code, err } = await run({
      DATABASE_PATH: broken,
      SOAPTANK_ERROR_REPORT_URL: `http://127.0.0.1:${receiver.port}/in`,
      SOAPTANK_ERROR_REPORT_TOKEN: 'tok',
    });
    expect(code).toBe(1);
    expect(JSON.parse(err.trim().split('\n').pop()!)).toMatchObject({ event: 'startup_failed' });
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      event: 'startup_failed',
      level: 'error',
      auth: 'Bearer tok',
    });
  }, 30000);

  test('with no receiver set up nothing is posted anywhere and the line is the only trace', async () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    // A receiver is listening, but nothing points at it: it must stay silent.
    const posted: unknown[] = [];
    const receiver = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: async (request) => {
        posted.push(await request.text());
        return new Response('ok');
      },
    });
    cleanups.push(() => void receiver.stop(true));
    const broken = join(dir.path, 'soaptank.sqlite');
    writeFileSync(broken, 'this is not a database file'.repeat(200));
    const { code, err } = await run({ DATABASE_PATH: broken });
    expect(code).toBe(1);
    expect(err.trim().split('\n').length).toBeGreaterThan(0);
    expect(JSON.parse(err.trim().split('\n').pop()!)).toMatchObject({ event: 'startup_failed' });
    await Bun.sleep(100);
    expect(posted).toEqual([]);
  }, 30000);
});
