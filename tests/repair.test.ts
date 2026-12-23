import { expect, test } from 'bun:test';
import {
  CRASH_AFTER_MS,
  LOG_LENGTH,
  Repair,
  TRY_LIMIT_MS,
  type RepairCommand,
  type RepairEvent,
} from '../src/game/render/repair';

// The repair decisions (decision 281): every trigger and the whole pace, on a hand-driven clock.

function driven(hasLayer = true) {
  const repair = new Repair(() => hasLayer);
  const clock = { now: 0 };
  const seen: (string | [number, string])[] = [];
  const take = (commands: RepairCommand[]) => {
    for (const command of commands)
      seen.push([clock.now, command.type === 'start' ? command.step : command.type]);
    return commands;
  };
  const send = (type: RepairEvent['type']) =>
    take(repair.handle({ type } as RepairEvent, clock.now));
  const fail = () => take(repair.handle({ type: 'tryFailed', reason: 'init' }, clock.now));
  /** Lets time pass, waking as the timer would. */
  const pass = (ms: number) => {
    const end = clock.now + ms;
    for (;;) {
      const wait = repair.nextWake(clock.now);
      if (wait === null || clock.now + wait > end) break;
      clock.now += wait;
      send('tick');
    }
    clock.now = end;
  };
  /** The tries begun, as `[time, step]`. */
  const tries = () => seen.filter((s) => s[1] === 'A' || s[1] === 'B');
  return { repair, clock, seen, send, fail, pass, tries };
}

test('a loss that is restored within 3 s gets step A at once, and no crash', () => {
  const d = driven();
  d.send('lost');
  expect(d.repair.holding).toBe(true);
  d.pass(900);
  expect(d.tries()).toEqual([]);
  d.send('restored');
  expect(d.tries()).toEqual([[900, 'A']]);
  d.send('tryOk');
  expect(d.repair.holding).toBe(false);
  expect(d.seen.at(-1)).toEqual([900, 'healthy']);
  expect(d.repair.nextWake(d.clock.now)).toBeNull();
});

test('a loss that is not restored gets step B after 3 s', () => {
  const d = driven();
  d.send('lost');
  d.pass(2999);
  expect(d.tries()).toEqual([]);
  d.pass(1);
  expect(d.tries()).toEqual([[3000, 'B']]);
});

test('three failed draws in a row get step A, or B without a layer; a good one starts over', () => {
  for (const layer of [true, false]) {
    const d = driven(layer);
    d.send('drawFailed');
    d.send('drawFailed');
    d.send('drawOk');
    d.send('drawFailed');
    d.send('drawFailed');
    expect(d.repair.holding).toBe(false);
    d.send('drawFailed');
    expect(d.tries()).toEqual([[0, layer ? 'A' : 'B']]);
  }
});

test('a layer that cannot be attached gets step B, also as the running step A', () => {
  const d = driven();
  d.send('attachFailed');
  expect(d.tries()).toEqual([[0, 'B']]);
  const a = driven();
  a.send('restored');
  a.send('attachFailed');
  expect(a.repair.log.tries).toMatchObject([{ step: 'A', ended: 'attach' }]);
  expect(a.seen.map((s) => (s as [number, string])[1])).toEqual(['A', 'cleanUp']);
  a.pass(1000);
  expect(a.tries().at(-1)).toEqual([1000, 'B']);
});

test('the whole pace: 0, 1, 3, 10, 20, 30, every 30 s, every 60 s after 5 minutes', () => {
  const d = driven();
  d.send('restored');
  const starts: number[] = [];
  for (let i = 0; i < 18; i++) {
    const [at] = d.tries().at(-1) as [number, string];
    if (starts.at(-1) !== at) starts.push(at);
    d.fail();
    const before = d.tries().length;
    while (d.tries().length === before) d.pass(1000);
  }
  const gaps = starts.slice(1).map((at, i) => at - starts[i]!);
  expect(gaps.slice(0, 7)).toEqual([1000, 3000, 10000, 20000, 30000, 30000, 30000]);
  expect(gaps.at(-1)).toBe(60000);
  expect(d.tries().filter((s) => (s as [number, string])[1] === 'A')).toHaveLength(1);
  // The pause planned before 5 minutes stays 30 s; every later one is 60 s.
  gaps.forEach((gap, i) =>
    expect(gap === 60000).toBe(starts[i]! >= 300000 || (i > 6 && gap > 30000)),
  );
});

test('a try that is not ready after 30 s is cleaned up and the next one planned', () => {
  const d = driven();
  d.send('restored');
  d.pass(TRY_LIMIT_MS - 1);
  expect(d.repair.step).toBe('A');
  d.pass(1);
  expect(d.seen.filter((s) => (s as [number, string])[1] === 'cleanUp')).toEqual([
    [TRY_LIMIT_MS, 'cleanUp'],
  ]);
  d.pass(1000);
  expect(d.tries().at(-1)).toEqual([TRY_LIMIT_MS + 1000, 'B']);
  expect(d.repair.log.tries).toEqual([{ step: 'A', start: 0, duration: 30000, ended: 'timeout' }]);
});

test('the crash is reported once per hold, after 10 s of visible time', () => {
  const d = driven();
  d.send('lost');
  d.pass(4000);
  d.send('hidden');
  d.pass(100000);
  expect(d.seen.some((s) => (s as [number, string])[1] === 'crash')).toBe(false);
  d.send('visible');
  d.pass(CRASH_AFTER_MS);
  const crashes = () => d.seen.filter((s) => (s as [number, string])[1] === 'crash');
  expect(crashes()).toEqual([[110000, 'crash']]);
  d.pass(100000);
  expect(crashes()).toHaveLength(1);
  // A new hold is reported anew.
  while (!d.repair.step) d.pass(1000);
  d.send('tryOk');
  d.send('lost');
  d.pass(CRASH_AFTER_MS);
  expect(crashes()).toHaveLength(2);
});

test('a hidden page has no timer and no try, and a try in it does not run out', () => {
  const d = driven();
  d.send('hidden');
  d.send('lost');
  d.send('restored');
  expect(d.repair.nextWake(d.clock.now)).toBeNull();
  d.pass(100000);
  expect(d.tries()).toEqual([]);
  d.send('visible');
  expect(d.tries()).toEqual([[100000, 'A']]);
  d.send('hidden');
  d.pass(100000);
  d.send('visible');
  expect(d.repair.step).toBe('A');
});

test('a shown page, a restore and input bring the next try forward, at most every 5 s', () => {
  for (const occasion of ['input', 'visible', 'restored'] as const) {
    const d = driven();
    d.send('restored');
    d.fail();
    d.pass(1000);
    d.fail();
    d.pass(3000);
    d.fail();
    // Planned in 10 s.
    d.pass(100);
    if (occasion === 'visible') d.send('hidden');
    d.send(occasion);
    expect(d.tries().at(-1)).toEqual([4100, 'B']);
    d.fail();
    d.send(occasion);
    expect(d.tries()).toHaveLength(4);
    d.pass(5000);
    if (occasion === 'visible') d.send('hidden');
    d.send(occasion);
    expect(d.tries().at(-1)).toEqual([9100, 'B']);
  }
});

test('the pace starts over only after 60 s of good drawing', () => {
  const d = driven();
  d.send('restored');
  d.send('tryOk');
  d.pass(59000);
  d.send('lost');
  d.send('restored');
  // The second try of the same pace: step B, brought forward by the restore.
  expect(d.tries().at(-1)).toEqual([59000, 'B']);
  d.send('tryOk');
  d.pass(60000);
  d.send('lost');
  d.send('restored');
  expect(d.tries().at(-1)).toEqual([119000, 'A']);
});

test('a context lost under a try ends it without clean up, and the restore goes on', () => {
  const d = driven();
  d.send('restored');
  d.send('lost');
  expect(d.repair.log.tries).toMatchObject([{ step: 'A', ended: 'lost' }]);
  expect(d.seen).toEqual([[0, 'A']]);
  d.pass(300);
  d.send('restored');
  expect(d.tries().at(-1)).toEqual([300, 'B']);
});

test('the log keeps the last 20 and counts all losses', () => {
  const d = driven();
  for (let i = 0; i < 30; i++) {
    d.send('lost');
    d.send('restored');
    while (!d.repair.step) d.pass(1000);
    d.send('tryOk');
    d.pass(10);
  }
  expect(d.repair.log.losses).toBe(30);
  for (const list of [d.repair.log.lost, d.repair.log.restored, d.repair.log.tries])
    expect(list).toHaveLength(LOG_LENGTH);
});
