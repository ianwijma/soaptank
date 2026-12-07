import { describe, expect, test } from 'bun:test';
import { validSubscriptions, type Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import {
  FUTURE_SKEW_MS,
  LATE_REPORT_WINDOW_MS,
  MAX_BODY_CHARS,
  MAX_RUNS_PER_REPORT,
  MAX_USES_PER_REPORT,
  MAX_USES_PER_RUN,
  inSendWindow,
  pruneRuns,
  reportsFor,
  unsentRuns,
  useKindOf,
  usesOfDesigns,
  validRuns,
  withUses,
  type KeptRun,
  type ReportedUse,
  type RunUses,
} from '../src/game/core/use-reports';
import {
  SEND_DELAY_MS,
  UseReporter,
  USE_REPORT_KEY,
  browserRandomId,
  type UseReporterOptions,
} from '../src/game/services/use-reports';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const sub = (id: string, over: Partial<Subscription> = {}): Subscription => ({
  id,
  version: 1,
  code: CODE,
  name: id,
  handle: 'ann',
  latestVersion: 1,
  seenVersion: 1,
  uses: 0,
  ...over,
});
const NOW = Date.UTC(2026, 11, 8, 12);
const HOUR = 60 * 60 * 1000;
const use = (tank: string, version = 1, kind: ReportedUse['kind'] = 'chosen'): ReportedUse => ({
  tank,
  version,
  kind,
});
const runId = (n: number) => `run-${String(n).padStart(16, '0')}`;
const run = (n: number, uses: ReportedUse[], ranAt = NOW): RunUses => ({
  run: runId(n),
  ranAt,
  uses,
});

describe('which tanks a run uses', () => {
  const held = [sub('foe-one', { version: 3 }), sub('foe-two', { pack: '2026-12-04' })];

  test('only subscribed workshop tanks count, each at the version held', () => {
    const designs = [
      { id: 'workshop:foe-one' },
      { id: 'workshop:foe-two' },
      { id: 'L10000100' }, // the player's own tank
      { id: 'enemy_tanks/12' }, // a built-in tank
      { id: 'workshop:not-subscribed' },
    ];
    expect(usesOfDesigns(designs, held)).toEqual([
      { tank: 'foe-one', version: 3, kind: 'chosen' },
      { tank: 'foe-two', version: 1, kind: 'pack' },
    ]);
  });

  test('a run of no workshop tank has no use', () => {
    expect(usesOfDesigns([{ id: 'L10000100' }], held)).toEqual([]);
    expect(usesOfDesigns([], held)).toEqual([]);
  });

  test('a tank is one use however often its design appears', () => {
    const twice = [{ id: 'workshop:foe-one' }, { id: 'workshop:foe-one' }];
    expect(usesOfDesigns(twice, held)).toHaveLength(1);
  });

  test('a tank from a pack counts as pack, any other as chosen', () => {
    expect(useKindOf(sub('a'))).toBe('chosen');
    expect(useKindOf(sub('a', { pack: '2026-12-04' }))).toBe('pack');
  });

  test('a pack week is kept in a stored subscription only when it is a date', () => {
    const stored = validSubscriptions([
      { ...sub('one'), pack: '2026-12-04' },
      { ...sub('two'), pack: 'last week' },
      sub('three'),
    ]);
    expect(stored.map((s) => s.pack)).toEqual(['2026-12-04', undefined, undefined]);
  });
});

describe('a run counts a tank once', () => {
  test('a tank taken again in the run adds nothing', () => {
    const start = run(1, [use('foe-one')]);
    expect(withUses(start, [use('foe-one'), use('foe-one', 2, 'pack')])).toBe(start);
  });

  test('a new tank is added after the ones counted', () => {
    const next = withUses(run(1, [use('foe-one')]), [use('foe-one'), use('foe-two')]);
    expect(next.uses.map((u) => u.tank)).toEqual(['foe-one', 'foe-two']);
  });
});

describe('the late-report window', () => {
  test('a run is sent until a little before the server stops taking it', () => {
    expect(inSendWindow(NOW, NOW)).toBe(true);
    expect(inSendWindow(NOW - LATE_REPORT_WINDOW_MS + 2 * HOUR, NOW)).toBe(true);
    expect(inSendWindow(NOW - LATE_REPORT_WINDOW_MS + HOUR / 2, NOW)).toBe(false);
    expect(inSendWindow(NOW - LATE_REPORT_WINDOW_MS - HOUR, NOW)).toBe(false);
  });

  test('a run that starts in the future is not sent, short skew apart', () => {
    expect(inSendWindow(NOW + FUTURE_SKEW_MS, NOW)).toBe(true);
    expect(inSendWindow(NOW + FUTURE_SKEW_MS + 1, NOW)).toBe(false);
  });

  test('runs the server would not take are left out of a report', () => {
    const old = run(1, [use('a')], NOW - LATE_REPORT_WINDOW_MS);
    const fresh = run(2, [use('b')]);
    const reports = reportsFor('device-0000000000000', [old, fresh], NOW);
    expect(reports.flatMap((r) => r.runs.map((x) => x.run))).toEqual([runId(2)]);
  });
});

describe('reports stay inside the server limits', () => {
  const many = (n: number, prefix = 'tank-') =>
    Array.from({ length: n }, (_, i) => use(`${prefix}${i}`));

  test('one small run is one report', () => {
    const reports = reportsFor('device-0000000000000', [run(1, [use('a'), use('b')])], NOW);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toEqual({
      device: 'device-0000000000000',
      runs: [{ run: runId(1), ranAt: NOW, uses: [use('a'), use('b')] }],
    });
  });

  test('nothing waiting is no report', () => {
    expect(reportsFor('device-0000000000000', [], NOW)).toEqual([]);
    expect(reportsFor('device-0000000000000', [run(1, [])], NOW)).toEqual([]);
  });

  test('more than 20 runs make more than one report', () => {
    const runs = Array.from({ length: 45 }, (_, i) => run(i + 1, [use('a')]));
    const reports = reportsFor('device-0000000000000', runs, NOW);
    expect(reports.map((r) => r.runs.length)).toEqual([20, 20, 5]);
    expect(Math.max(...reports.map((r) => r.runs.length))).toBeLessThanOrEqual(MAX_RUNS_PER_REPORT);
  });

  test('a long run is cut into entries of its own id, never over the limits', () => {
    const reports = reportsFor('device-0000000000000', [run(1, many(450))], NOW);
    const all = reports.flatMap((r) => r.runs);
    expect(new Set(all.map((x) => x.run))).toEqual(new Set([runId(1)]));
    expect(all.flatMap((x) => x.uses)).toHaveLength(450);
    for (const report of reports) {
      expect(report.runs.reduce((n, x) => n + x.uses.length, 0)).toBeLessThanOrEqual(
        MAX_USES_PER_REPORT,
      );
      for (const entry of report.runs)
        expect(entry.uses.length).toBeLessThanOrEqual(MAX_USES_PER_RUN);
      expect(JSON.stringify(report).length).toBeLessThanOrEqual(MAX_BODY_CHARS);
    }
  });

  test('long ids are cut by size', () => {
    const long = Array.from({ length: 100 }, (_, i) => use(`${'x'.repeat(60)}${i}`));
    const reports = reportsFor('device-0000000000000', [run(1, long)], NOW);
    expect(reports.length).toBeGreaterThan(1);
    for (const report of reports)
      expect(JSON.stringify(report).length).toBeLessThanOrEqual(MAX_BODY_CHARS);
    expect(reports.flatMap((r) => r.runs).flatMap((x) => x.uses)).toHaveLength(100);
  });
});

describe('what is kept', () => {
  const kept = (n: number, uses: ReportedUse[], sent = 0, ranAt = NOW): KeptRun => ({
    ...run(n, uses, ranAt),
    sent,
  });

  test('a stored list is read strictly: bad runs and uses leave, a run once, a tank once', () => {
    const read = validRuns([
      kept(1, [use('a'), use('a'), use('b')], 9),
      kept(1, [use('c')]),
      { run: 'short', ranAt: NOW, uses: [] },
      { run: runId(2), ranAt: -1, uses: [] },
      { run: runId(3), ranAt: NOW, uses: [{ tank: 'a b', version: 1, kind: 'chosen' }, use('d')] },
      { run: runId(4), ranAt: NOW, uses: [{ tank: 'a', version: 1, kind: 'cheat' }] },
      'junk',
    ]);
    expect(read.map((r) => [r.run, r.uses.map((u) => u.tank), r.sent])).toEqual([
      [runId(1), ['a', 'b'], 2],
      [runId(3), ['d'], 0],
      [runId(4), [], 0],
    ]);
    expect(validRuns('nope')).toEqual([]);
  });

  test('only the part the server has not taken is sent', () => {
    const waiting = unsentRuns([kept(1, [use('a'), use('b')], 1), kept(2, [use('c')], 1)]);
    expect(waiting).toEqual([run(1, [use('b')])]);
  });

  test('a run goes when the server no longer takes it, or when all of it was taken', () => {
    const live = new Set([runId(1)]);
    const runs = [
      kept(1, [use('a')], 1), // the run a profile is in, all taken: stays
      kept(2, [use('a')], 1), // taken, not live: goes
      kept(3, [use('a')], 0), // waiting: stays
      kept(4, [use('a')], 0, NOW - LATE_REPORT_WINDOW_MS - 1), // too old: goes
    ];
    expect(pruneRuns(runs, live, NOW).map((r) => r.run)).toEqual([runId(1), runId(3)]);
  });
});

// ---- The service --------------------------------------------------------------------------

interface Call {
  url: string;
  init: RequestInit;
  body: { device: string; runs: { run: string; ranAt: number; uses: ReportedUse[] }[] };
}

function memoryStorage(initial?: string) {
  let text = initial ?? null;
  return {
    getItem: (key: string) => (key === USE_REPORT_KEY ? text : null),
    setItem: (key: string, value: string) => {
      if (key === USE_REPORT_KEY) text = value;
    },
    read: () => (text ? JSON.parse(text) : null),
  };
}

function reporter(
  answers: (call: Call) => Response | Promise<Response> = () => new Response('{}', { status: 200 }),
  over: Partial<UseReporterOptions> = {},
) {
  const calls: Call[] = [];
  const timers: { run: () => void; ms: number }[] = [];
  let clock = NOW;
  let ids = 0;
  const storage = memoryStorage();
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      url: String(url),
      init: init ?? {},
      body: JSON.parse(String(init?.body)),
    };
    calls.push(call);
    return answers(call);
  }) as typeof fetch;
  const instance = new UseReporter({
    baseUrl: 'https://api.example.test',
    storage,
    fetch: fakeFetch,
    now: () => clock,
    randomId: () => `id-${String(++ids).padStart(16, '0')}`,
    online: () => true,
    setTimer: (run, ms) => {
      timers.push({ run, ms });
      return timers.length;
    },
    ...over,
  });
  return {
    instance,
    calls,
    timers,
    storage,
    advance: (ms: number) => (clock += ms),
  };
}

describe('the use reporter', () => {
  test('a run start is sent once, as one run of its own id', async () => {
    const t = reporter();
    t.instance.startRun('profile-1', [use('foe-one'), use('foe-two', 2, 'pack')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(1);
    const call = t.calls[0]!;
    expect(call.url).toBe('https://api.example.test/uses');
    expect(call.init.method).toBe('POST');
    expect((call.init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(call.body.runs).toHaveLength(1);
    expect(call.body.runs[0]!.run).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(call.body.runs[0]!.ranAt).toBe(NOW);
    expect(call.body.runs[0]!.uses).toEqual([use('foe-one'), use('foe-two', 2, 'pack')]);
    expect(call.body.device).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(t.instance.waiting()).toBe(false);
  });

  test('uses wait a few seconds so one report holds a run start and what follows', () => {
    const t = reporter();
    t.instance.startRun('profile-1', [use('foe-one')]);
    t.instance.addUses('profile-1', [use('mine')]);
    expect(t.calls).toHaveLength(0);
    expect(t.timers).toHaveLength(1);
    expect(t.timers[0]!.ms).toBe(SEND_DELAY_MS);
  });

  test('a tank taken on an upgrade joins the run, and counts once there', async () => {
    const t = reporter();
    t.instance.startRun('profile-1', [use('foe-one')]);
    t.instance.addUses('profile-1', [use('mine')]);
    t.instance.addUses('profile-1', [use('mine'), use('foe-one')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]!.body.runs[0]!.uses.map((u) => u.tank)).toEqual(['foe-one', 'mine']);
  });

  test('a take after the first report sends only what is new, in the same run', async () => {
    const t = reporter();
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    t.instance.addUses('profile-1', [use('mine')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]!.body.runs).toHaveLength(1);
    expect(t.calls[1]!.body.runs[0]!.run).toBe(t.calls[0]!.body.runs[0]!.run);
    expect(t.calls[1]!.body.runs[0]!.uses).toEqual([use('mine')]);
  });

  test('a new run has its own id, and the profile slots keep their own runs', async () => {
    const t = reporter();
    t.instance.startRun('profile-1', [use('a')]);
    t.instance.startRun('profile-2', [use('a')]);
    t.instance.startRun('profile-1', [use('a')]);
    t.instance.addUses('profile-2', [use('b')]);
    await t.instance.flush();
    const runs = t.calls.flatMap((c) => c.body.runs);
    expect(new Set(runs.map((r) => r.run)).size).toBe(3);
    const second = runs.find((r) => r.uses.some((u) => u.tank === 'b'))!;
    expect(second.uses.map((u) => u.tank)).toEqual(['a', 'b']);
  });

  test('a run with no workshop tank sends nothing, but the upgrade after it joins its run', async () => {
    const t = reporter();
    t.instance.startRun('profile-1', []);
    await t.instance.flush();
    expect(t.calls).toHaveLength(0);
    t.instance.addUses('profile-1', [use('mine')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(1);
  });

  test('taking nothing, or no workshop tank, makes no request at all', async () => {
    const t = reporter();
    t.instance.addUses('profile-1', []);
    await t.instance.flush();
    expect(t.calls).toHaveLength(0);
    expect(t.timers).toHaveLength(0);
    expect(t.storage.read()).toBeNull();
  });

  test('a report that failed is sent again as it was, and the run id is the same', async () => {
    let fail = true;
    const t = reporter(() =>
      fail ? new Response('', { status: 503 }) : new Response('{}', { status: 200 }),
    );
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    expect(t.instance.waiting()).toBe(true);
    fail = false;
    t.advance(10 * 60 * 1000);
    await t.instance.flush();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]!.body.runs).toEqual(t.calls[0]!.body.runs);
    expect(t.instance.waiting()).toBe(false);
    await t.instance.flush();
    expect(t.calls).toHaveLength(2);
  });

  test('a refusal for too many reports waits for the time the server names', async () => {
    let limited = true;
    const t = reporter(() =>
      limited
        ? new Response('{}', { status: 429, headers: { 'Retry-After': '1200' } })
        : new Response('{}', { status: 200 }),
    );
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    t.advance(60 * 1000);
    limited = false;
    await t.instance.flush();
    expect(t.calls).toHaveLength(1);
    t.advance(20 * 60 * 1000);
    await t.instance.flush();
    expect(t.calls).toHaveLength(2);
    expect(t.instance.waiting()).toBe(false);
  });

  test('a report the server calls wrong is not sent again', async () => {
    const t = reporter(() => new Response('{}', { status: 400 }));
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    expect(t.instance.waiting()).toBe(false);
  });

  test('a run too old for the server is dropped without a request', async () => {
    const t = reporter(() => new Response('', { status: 503 }));
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    t.advance(LATE_REPORT_WINDOW_MS);
    await t.instance.flush();
    expect(t.calls).toHaveLength(1);
    expect(t.instance.waiting()).toBe(false);
  });

  test('a run that went past the window gets a new id for a later upgrade', async () => {
    const t = reporter();
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    t.advance(LATE_REPORT_WINDOW_MS);
    t.instance.addUses('profile-1', [use('mine')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]!.body.runs[0]!.run).not.toBe(t.calls[0]!.body.runs[0]!.run);
    expect(t.calls[1]!.body.runs[0]!.ranAt).toBe(NOW + LATE_REPORT_WINDOW_MS);
  });

  test('what waits is kept on the device and sent by the next visit', async () => {
    const offline = reporter(() => new Response('', { status: 503 }));
    offline.instance.startRun('profile-1', [use('foe-one')]);
    await offline.instance.flush();
    const stored = JSON.stringify(offline.storage.read());
    const next = reporter(undefined, { storage: memoryStorage(stored) });
    expect(next.instance.waiting()).toBe(true);
    await next.instance.flush();
    expect(next.calls).toHaveLength(1);
    expect(next.calls[0]!.body.device).toBe(offline.calls[0]!.body.device);
    expect(next.calls[0]!.body.runs[0]!.run).toBe(offline.calls[0]!.body.runs[0]!.run);
  });

  test('a resumed run adds to the run it began as', async () => {
    const first = reporter();
    first.instance.startRun('profile-1', [use('foe-one')]);
    await first.instance.flush();
    const stored = JSON.stringify(first.storage.read());
    const later = reporter(undefined, { storage: memoryStorage(stored) });
    later.instance.addUses('profile-1', [use('mine')]);
    await later.instance.flush();
    expect(later.calls[0]!.body.runs[0]!.run).toBe(first.calls[0]!.body.runs[0]!.run);
  });

  test('offline, nothing is sent, nothing is thrown, and the uses wait', async () => {
    const t = reporter(undefined, { online: () => false });
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(0);
    expect(t.instance.waiting()).toBe(true);
  });

  test('a network that throws is silent', async () => {
    const t = reporter(() => {
      throw new TypeError('Failed to fetch');
    });
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    expect(t.instance.waiting()).toBe(true);
  });

  test('no workshop address means nothing is kept or sent', async () => {
    const t = reporter(undefined, { baseUrl: null });
    t.instance.startRun('profile-1', [use('foe-one')]);
    t.instance.addUses('profile-1', [use('mine')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(0);
    expect(t.timers).toHaveLength(0);
    expect(t.storage.read()).toBeNull();
  });

  test('a storage that refuses is not an error: the uses are kept for this page', async () => {
    const refusing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const t = reporter(undefined, { storage: refusing });
    t.instance.startRun('profile-1', [use('foe-one')]);
    t.instance.addUses('profile-1', [use('mine')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]!.body.runs[0]!.uses).toHaveLength(2);
  });

  test('a storage that takes a write and then refuses keeps what the page knows', async () => {
    const inner = memoryStorage();
    let writes = 0;
    const flaky = {
      getItem: inner.getItem,
      setItem: (key: string, value: string) => {
        if (++writes > 1) throw new Error('quota');
        inner.setItem(key, value);
      },
    };
    const t = reporter(undefined, { storage: flaky });
    t.instance.startRun('profile-1', [use('foe-one')]);
    t.instance.addUses('profile-1', [use('mine')]);
    await t.instance.flush();
    // Both uses were sent, though the second write was refused and the storage holds the first.
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]!.body.runs[0]!.uses.map((u) => u.tank)).toEqual(['foe-one', 'mine']);
    expect(t.instance.waiting()).toBe(false);
  });

  test('a report that was taken stays taken when a later one fails', async () => {
    let calls = 0;
    const t = reporter(() =>
      ++calls === 1 ? new Response('{}', { status: 200 }) : new Response('', { status: 503 }),
    );
    for (let i = 0; i < 25; i++) t.instance.startRun(`profile-${i}`, [use('foe-one')]);
    await t.instance.flush();
    // 25 runs make two reports; the first (20 runs) was taken and the second was not.
    expect(t.calls).toHaveLength(2);
    t.advance(10 * 60 * 1000);
    await t.instance.flush();
    expect(t.calls).toHaveLength(3);
    expect(t.calls[2]!.body.runs).toHaveLength(5);
  });

  test('a call with no answer rests a minute before the next', async () => {
    let down = true;
    const t = reporter(() => {
      if (down) throw new TypeError('Failed to fetch');
      return new Response('{}', { status: 200 });
    });
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    down = false;
    await t.instance.flush();
    expect(t.calls).toHaveLength(1);
    t.advance(61 * 1000);
    await t.instance.flush();
    expect(t.calls).toHaveLength(2);
    expect(t.instance.waiting()).toBe(false);
  });

  test('a run that began with no subscribed tank leaves no run for a later take', async () => {
    const t = reporter();
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    t.instance.endRun('profile-1');
    t.instance.addUses('profile-1', [use('foe-one')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]!.body.runs[0]!.run).not.toBe(t.calls[0]!.body.runs[0]!.run);
    // Ending a run the slot does not have writes nothing.
    const other = reporter();
    other.instance.endRun('profile-9');
    expect(other.storage.read()).toBeNull();
  });

  test('a stored state that is garbage is started over', async () => {
    const t = reporter(undefined, { storage: memoryStorage('{"device":5,"runs":"x"}') });
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    expect(t.calls).toHaveLength(1);
  });

  test('the request carries the cookie, the game origin only and nothing about the player', async () => {
    const t = reporter();
    t.instance.startRun('profile-1', [use('foe-one')]);
    await t.instance.flush();
    const init = t.calls[0]!.init;
    expect(init.credentials).toBe('include');
    expect(init.referrerPolicy).toBe('no-referrer');
    expect(Object.keys(t.calls[0]!.body).sort()).toEqual(['device', 'runs']);
    expect(JSON.stringify(t.calls[0]!.body)).not.toContain('profile-1');
  });

  test('two sends at once make one request', async () => {
    let release: () => void = () => {};
    const t = reporter(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(new Response('{}', { status: 200 }));
        }),
    );
    t.instance.startRun('profile-1', [use('foe-one')]);
    const a = t.instance.flush();
    const b = t.instance.flush();
    release();
    await Promise.all([a, b]);
    expect(t.calls).toHaveLength(1);
  });
});

describe('the random id', () => {
  test('is of the form the server takes, and different each time', () => {
    const a = browserRandomId();
    const b = browserRandomId();
    expect(a).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(a).not.toBe(b);
  });
});
