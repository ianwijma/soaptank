import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/app';
import { ADDRESS_LIMITS } from '../src/auth/address-limit';
import type { Connection } from '../src/db';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { tanks, useCounts, useDeviceBuckets, useRuns } from '../src/schema';
import { startSession } from '../src/sessions';
import {
  DEVICE_LIMIT,
  FUTURE_SKEW_MS,
  LATE_REPORT_WINDOW_MS,
  MAX_RUNS_PER_REPORT,
  MAX_USES_PER_REPORT,
  MAX_USES_PER_RUN,
  MAX_USE_REPORT_BYTES,
  countUses,
  runInWindow,
  takeDeviceSlot,
} from '../src/uses';
import { NOW, TEST_AUTH, addTank, addUser, throwawayDatabase } from './helpers';

const GAME = TEST_AUTH.gameOrigin;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const TODAY = new Date(NOW).toISOString().slice(0, 10);

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

let counter = 0;
/** A 22-character random-looking id, as the game makes them. */
const randomId = (prefix = 'run') => `${prefix}${String(++counter).padStart(18, '0')}`;

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const clock = { now: NOW };
  const app = createApp(connection, { now: () => clock.now, auth: TEST_AUTH });
  const owner = addUser(connection, { handle: 'ann' });
  const tank = addTank(connection, owner);
  const device = randomId('dev');
  const send = (
    body: unknown,
    headers: Record<string, string> = {},
    method = 'POST',
    path = '/uses',
  ) =>
    app.request(path, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: GAME, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const report = (
    runs: unknown,
    extra: { device?: string; headers?: Record<string, string> } = {},
  ) => send({ device: extra.device ?? device, runs }, extra.headers);
  const run = (
    uses: { tank: string; version?: number; kind?: 'chosen' | 'pack' }[],
    extra: { run?: string; ranAt?: number } = {},
  ) => ({
    run: extra.run ?? randomId(),
    ranAt: extra.ranAt ?? NOW,
    uses: uses.map((u) => ({ tank: u.tank, version: u.version ?? 1, kind: u.kind ?? 'chosen' })),
  });
  const counts = () => connection.db.select().from(useCounts).all();
  const total = () => counts().reduce((n, row) => n + row.count, 0);
  return { connection, clock, app, owner, tank, device, send, report, run, counts, total };
}
type Json = Record<string, unknown>;
const json = async (response: Response) => (await response.json()) as Json;

describe('counting a use', () => {
  test('a run counts the tank once, per version and kind, on the day of the report', async () => {
    const { report, run, tank, counts } = world();
    const response = await report([run([{ tank }])]);
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({ counted: 1, duplicates: 0, ignored: 0 });
    expect(counts()).toEqual([{ tankId: tank, version: 1, day: TODAY, kind: 'chosen', count: 1 }]);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  test('a report sent again counts nothing twice', async () => {
    const { report, run, tank, total } = world();
    const first = run([{ tank }]);
    expect(await json(await report([first]))).toEqual({ counted: 1, duplicates: 0, ignored: 0 });
    expect(await json(await report([first]))).toEqual({ counted: 0, duplicates: 1, ignored: 0 });
    expect(total()).toBe(1);
  });

  test('the same tank twice in one run, even as two kinds, counts once', async () => {
    const { report, run, tank, total, connection } = world();
    const response = await report([
      run([
        { tank, kind: 'chosen' },
        { tank, kind: 'pack' },
        { tank, kind: 'chosen' },
      ]),
    ]);
    expect(await json(response)).toEqual({ counted: 1, duplicates: 2, ignored: 0 });
    expect(total()).toBe(1);
    expect(connection.db.select().from(useRuns).all()).toHaveLength(1);
  });

  test('another run counts again; the author’s own runs count like anyone’s', async () => {
    const { report, run, tank, total } = world();
    await report([run([{ tank }]), run([{ tank }]), run([{ tank }])]);
    expect(total()).toBe(3);
  });

  test('uses of chosen and pack are kept apart, and so are versions', async () => {
    const { report, run, tank, counts, connection, owner } = world();
    connection.sqlite.run(
      "insert into tank_versions (tank_id, version, code, usable_as_enemy, usable_by_player, published_at, tier, stats, stats_version) values (?, 2, 'ST2.example', 1, 0, 1, 1, '{}', 1)",
      [tank],
    );
    connection.sqlite.run('update tanks set latest_version = 2 where id = ?', [tank]);
    expect(owner).toBeTruthy();
    await report([
      run([{ tank, version: 1, kind: 'chosen' }]),
      run([{ tank, version: 2, kind: 'chosen' }]),
      run([{ tank, version: 2, kind: 'pack' }]),
    ]);
    const rows = counts().map((r) => `${r.version}:${r.kind}:${r.count}`);
    expect(rows.sort()).toEqual(['1:chosen:1', '2:chosen:1', '2:pack:1']);
  });

  test('uses add up in a day and are separate days apart', async () => {
    const { report, run, tank, clock, counts } = world();
    await report([run([{ tank }])]);
    await report([run([{ tank }])]);
    clock.now = NOW + DAY;
    await report([run([{ tank }], { ranAt: NOW + DAY })]);
    expect(counts().map((r) => r.count)).toEqual([2, 1]);
  });

  test('the day is the day of the report, whatever day the run claims', async () => {
    const { report, run, tank, counts, clock } = world();
    clock.now = NOW + 3 * DAY;
    await report([run([{ tank }], { ranAt: NOW + DAY })]);
    expect(counts().map((r) => r.day)).toEqual([
      new Date(NOW + 3 * DAY).toISOString().slice(0, 10),
    ]);
  });

  test('a tank that is removed, unknown or without that version is ignored, and says nothing why', async () => {
    const { report, run, tank, connection, owner, total } = world();
    const removed = addTank(connection, owner);
    connection.db
      .update(tanks)
      .set({ removedAt: NOW, removedBy: owner })
      .where(eq(tanks.id, removed))
      .run();
    const response = await report([
      run([{ tank: removed }, { tank: 'unknown-tank' }, { tank, version: 9 }, { tank }]),
    ]);
    expect(await json(response)).toEqual({ counted: 1, duplicates: 0, ignored: 3 });
    expect(total()).toBe(1);
  });

  test('a hidden tank still counts: hiding is about lists', async () => {
    const { report, run, connection, owner, total } = world();
    const hidden = addTank(connection, owner);
    connection.db
      .update(tanks)
      .set({ hiddenFromPublisherPage: true })
      .where(eq(tanks.id, hidden))
      .run();
    await report([run([{ tank: hidden }])]);
    expect(total()).toBe(1);
  });
});

describe('the late-report window', () => {
  test('a run is taken up to 7 days after it started and not after', async () => {
    const { report, run, tank, total } = world();
    const inside = await report([run([{ tank }], { ranAt: NOW - LATE_REPORT_WINDOW_MS })]);
    expect(await json(inside)).toEqual({ counted: 1, duplicates: 0, ignored: 0 });
    const late = await report([run([{ tank }], { ranAt: NOW - LATE_REPORT_WINDOW_MS - 1 })]);
    expect(await json(late)).toEqual({ counted: 0, duplicates: 0, ignored: 1 });
    expect(total()).toBe(1);
  });

  test('a run that claims to be in the future is not taken, a little skew is', async () => {
    expect(runInWindow(NOW + FUTURE_SKEW_MS, NOW)).toBe(true);
    expect(runInWindow(NOW + FUTURE_SKEW_MS + 1, NOW)).toBe(false);
    const { report, run, tank, total } = world();
    await report([run([{ tank }], { ranAt: NOW + HOUR })]);
    expect(total()).toBe(0);
  });

  test('a late run in a batch does not stop the others in it', async () => {
    const { report, run, tank, total } = world();
    const response = await report([
      run([{ tank }], { ranAt: NOW - 30 * DAY }),
      run([{ tank }], { ranAt: NOW - DAY }),
    ]);
    expect(await json(response)).toEqual({ counted: 1, duplicates: 0, ignored: 1 });
    expect(total()).toBe(1);
  });
});

describe('what a report may hold', () => {
  test('is refused whole when anything is wrong, and counts nothing', async () => {
    const { report, run, tank, total, send, device } = world();
    const good = run([{ tank }]);
    const bad: [string, unknown][] = [
      ['no runs', []],
      ['runs not a list', { run: 'x' }],
      ['too many runs', Array.from({ length: MAX_RUNS_PER_REPORT + 1 }, () => run([{ tank }]))],
      ['no uses', [{ ...good, uses: [] }]],
      [
        'too many uses in a run',
        [run(Array.from({ length: MAX_USES_PER_RUN + 1 }, () => ({ tank })))],
      ],
      ['a short run id', [{ ...good, run: 'short' }]],
      ['an odd run id', [{ ...good, run: 'a b'.padEnd(20, 'x') }]],
      ['ranAt not a whole number', [{ ...good, ranAt: 1.5 }]],
      ['ranAt text', [{ ...good, ranAt: '1' }]],
      ['an unknown field of a run', [{ ...good, account: 'x' }]],
      [
        'an unknown field of a use',
        [{ ...good, uses: [{ tank, version: 1, kind: 'chosen', x: 1 }] }],
      ],
      ['a kind that is not one', [{ ...good, uses: [{ tank, version: 1, kind: 'other' }] }]],
      ['version 0', [{ ...good, uses: [{ tank, version: 0, kind: 'chosen' }] }]],
      ['an odd tank id', [{ ...good, uses: [{ tank: 'a b', version: 1, kind: 'chosen' }] }]],
      ['a use that is not an object', [{ ...good, uses: ['x'] }]],
      ['a run that is not an object', [5]],
    ];
    for (const [label, runs] of bad) {
      const response = await report(runs);
      expect(response.status, label).toBe(400);
      expect((await json(response)).error, label).toBe('bad_report');
    }
    // A whole report over the number of uses.
    const many = Array.from({ length: 3 }, () =>
      run(Array.from({ length: Math.floor(MAX_USES_PER_REPORT / 3) + 1 }, () => ({ tank }))),
    );
    expect((await report(many)).status).toBe(400);
    // The device id and the fields of the report.
    expect((await send({ device: 'short', runs: [good] })).status).toBe(400);
    expect((await send({ runs: [good] })).status).toBe(400);
    expect((await send({ device, runs: [good], account: 'x' })).status).toBe(400);
    expect((await send('not json')).status).toBe(400);
    expect((await send([])).status).toBe(400);
    expect(total()).toBe(0);
  });

  test('a body over the limit is refused with 413', async () => {
    const { send, run, tank, total } = world();
    const response = await send(
      JSON.stringify({ device: 'x'.repeat(100_000), runs: [run([{ tank }])] }),
    );
    expect(response.status).toBe(413);
    expect(total()).toBe(0);
  });

  test('a report of the most uses, with ids as long as the game makes them, fits the body limit', async () => {
    const { report, run, total } = world();
    // 22 characters, as `newId` makes them. The tanks are not there, so nothing counts.
    const unknown = (i: number) => ({ tank: `${'t'.repeat(18)}${String(i).padStart(4, '0')}` });
    const runs = Array.from({ length: 2 }, (_, r) =>
      run(Array.from({ length: MAX_USES_PER_REPORT / 2 }, (_, i) => unknown(r * 1000 + i))),
    );
    const size = JSON.stringify({ device: randomId('dev'), runs }).length;
    expect(size).toBeGreaterThan(10_000);
    expect(size).toBeLessThan(MAX_USE_REPORT_BYTES);
    const response = await report(runs);
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({
      counted: 0,
      duplicates: 0,
      ignored: MAX_USES_PER_REPORT,
    });
    expect(total()).toBe(0);
  });
});

describe('who may send', () => {
  test('nobody needs a login, but the request must come from the game and be JSON', async () => {
    const { send, run, tank, device, total } = world();
    expect((await send({ device, runs: [run([{ tank }])] })).status).toBe(200);
    const foreign = await send(
      { device, runs: [run([{ tank }])] },
      { Origin: 'https://evil.example' },
    );
    expect(foreign.status).toBe(403);
    expect((await send('x', { 'Content-Type': 'text/plain' })).status).toBe(415);
    expect(total()).toBe(1);
  });

  test('the game’s origin is allowed with credentials, and nobody else’s', async () => {
    const { send, run, tank, device } = world();
    const response = await send({ device, runs: [run([{ tank }])] });
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(GAME);
    expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
    const preflight = await send('', { 'Access-Control-Request-Method': 'POST' }, 'OPTIONS');
    expect(preflight.status).toBe(204);
    const foreign = await send('', { Origin: 'https://evil.example' }, 'OPTIONS');
    expect(foreign.status).toBe(403);
  });

  test('a logged-in player counts like anyone else, and a moderator and the owner do too', async () => {
    const { send, run, tank, device, total, connection } = world();
    for (const values of [
      {},
      { role: 'moderator' as const },
      { discordId: TEST_AUTH.ownerDiscordId },
    ]) {
      const user = addUser(connection, values);
      const { id } = startSession(connection, user, true, NOW);
      const response = await send(
        { device, runs: [run([{ tank }])] },
        { Cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` },
      );
      expect((await json(response)).counted).toBe(1);
    }
    expect(total()).toBe(3);
  });

  test('a banned account that is logged in counts nothing and is answered like the rest (decision 87)', async () => {
    const { send, run, tank, device, total, connection } = world();
    const banned = addUser(connection, { bannedAt: NOW - 1 });
    const { id } = startSession(connection, banned, true, NOW);
    const response = await send(
      { device, runs: [run([{ tank }])] },
      { Cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` },
    );
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({ counted: 0, duplicates: 0, ignored: 1 });
    expect(total()).toBe(0);
    // Without the cookie the same sender is not recognised: that is the reading of the decision.
    expect((await json(await send({ device, runs: [run([{ tank }])] }))).counted).toBe(1);
  });

  test('a cookie that is not a session is no login', async () => {
    const { send, run, tank, device } = world();
    const response = await send(
      { device, runs: [run([{ tank }])] },
      { Cookie: `${SESSION_COOKIE_FULL_NAME}=nonsense` },
    );
    expect((await json(response)).counted).toBe(1);
  });
});

describe('the limits (decisions 80 and 89)', () => {
  test('a device may send 60 reports an hour; the 61st is a 429 with Retry-After, and an hour later it is let in', async () => {
    const { report, run, tank, clock, total } = world();
    clock.now = NOW + 10 * 60 * 1000; // ten past midnight
    for (let i = 0; i < DEVICE_LIMIT.limit; i++) {
      // Other addresses would be needed past 300; this stays well under it.
      expect((await report([run([{ tank }], { ranAt: clock.now })])).status).toBe(200);
    }
    const refused = await report([run([{ tank }], { ranAt: clock.now })]);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe(String(50 * 60));
    expect(await json(refused)).toMatchObject({ error: 'too_many_reports' });
    expect(total()).toBe(DEVICE_LIMIT.limit);
    clock.now = NOW + HOUR;
    expect((await report([run([{ tank }], { ranAt: clock.now })])).status).toBe(200);
  });

  test('a refused report does not use more of the allowance, and another device has its own', async () => {
    const { report, run, tank, clock } = world();
    clock.now = NOW + 10 * 60 * 1000;
    for (let i = 0; i < DEVICE_LIMIT.limit + 5; i++)
      await report([run([{ tank }], { ranAt: clock.now })]);
    const other = randomId('dev');
    expect((await report([run([{ tank }], { ranAt: clock.now })], { device: other })).status).toBe(
      200,
    );
  });

  test('an address may send 300 reports an hour, over any number of devices; then 429', async () => {
    const { report, run, tank, clock } = world();
    const limit = ADDRESS_LIMITS.useReport.limit;
    for (let i = 0; i < limit; i++) {
      const response = await report([run([{ tank }])], { device: randomId('dev') });
      expect(response.status, String(i)).toBe(200);
    }
    const refused = await report([run([{ tank }])], { device: randomId('dev') });
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    clock.now = NOW + HOUR + 1;
    expect(
      (await report([run([{ tank }], { ranAt: clock.now })], { device: randomId('dev') })).status,
    ).toBe(200);
  });

  test('the address counters live in memory only: nothing about an address is in the database', async () => {
    const { report, run, tank, connection } = world();
    await report([run([{ tank }])], { headers: { 'CF-Connecting-IP': '203.0.113.7' } });
    const everything = JSON.stringify(
      connection.sqlite
        .query("select name from sqlite_master where type = 'table'")
        .all()
        .flatMap((t) =>
          connection.sqlite.query(`select * from ${(t as { name: string }).name}`).all(),
        ),
    );
    expect(everything).not.toContain('203.0.113.7');
    // The device is kept as a hash, never as the id the game made.
    const { device } = world();
    expect(JSON.stringify(connection.db.select().from(useDeviceBuckets).all())).not.toContain(
      device,
    );
  });

  test('buckets older than a day are dropped by the next report', () => {
    const { connection } = world();
    takeDeviceSlot(connection, randomId('dev'), NOW);
    expect(connection.db.select().from(useDeviceBuckets).all()).toHaveLength(1);
    takeDeviceSlot(connection, randomId('dev'), NOW + 2 * DAY);
    expect(connection.db.select().from(useDeviceBuckets).all()).toHaveLength(1);
  });
});

describe('countUses itself', () => {
  test('is one transaction: a failure in the middle counts none of the batch', () => {
    const { connection, tank } = world();
    const ok = {
      run: randomId(),
      ranAt: NOW,
      uses: [{ tank, version: 1, kind: 'chosen' as const }],
    };
    // A kind the table refuses makes the second insert throw.
    const broken = {
      run: randomId(),
      ranAt: NOW,
      uses: [{ tank, version: 1, kind: 'weird' as unknown as 'chosen' }],
    };
    expect(() => countUses(connection, [ok, broken], NOW)).toThrow();
    expect(connection.db.select().from(useRuns).all()).toEqual([]);
    expect(connection.db.select().from(useCounts).all()).toEqual([]);
  });
});
