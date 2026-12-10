import { describe, expect, test } from 'bun:test';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import {
  WorkshopAnswerError,
  isPackWeek,
  readWorkshopPack,
  readWorkshopPackList,
  workshopPackPath,
} from '../src/game/core/workshop-api';
import {
  canonicalWorkshopTail,
  parseWorkshopPlace,
  placeFilters,
  workshopPlaceOf,
  workshopTail,
} from '../src/game/core/workshop-address';
import {
  COLUMN_ROWS,
  builtText,
  columnsOf,
  isEarlierWeek,
  isoWeekNumber,
  longDate,
  packFacts,
  packPath,
  ribbonOf,
  shortDate,
  shownWeek,
  tanksText,
  weekTitle,
} from '../src/game/core/workshop-packs';
import { WorkshopError, createWorkshopClient } from '../src/game/services/workshop-client';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: false, parts: [part(1003), part(2001, 500)] });
const FRIDAY = Date.UTC(2026, 11, 4, 6, 0);

const packTank = (rank: number, over: Record<string, unknown> = {}) => ({
  rank,
  id: `tank-${rank}`,
  version: 2,
  name: `Tank ${rank}`,
  publisher: { id: 'ann-id', handle: 'ann' },
  code: CODE,
  ...over,
});
const tierOf = (tier: number, count: number, from = 1) => ({
  tier,
  tanks: Array.from({ length: count }, (_, i) =>
    packTank(from + i, { id: `t${tier}-${from + i}` }),
  ),
});
const packAnswer = (over: Record<string, unknown> = {}) => ({
  week: '2026-12-04',
  perTier: 10,
  builtAt: FRIDAY,
  tiers: [tierOf(1, 10), tierOf(2, 9), tierOf(4, 3)],
  ...over,
});

describe('the pack readers', () => {
  test('a pack date is a real calendar date, nothing else', () => {
    expect(isPackWeek('2026-12-04')).toBe(true);
    for (const bad of ['2026-02-31', '2026-13-01', '2026-1-1', 'last week', '', 5, null])
      expect(isPackWeek(bad), String(bad)).toBe(false);
    expect(workshopPackPath('2026-12-04')).toBe('/packs/2026-12-04');
    expect(() => workshopPackPath('2026-02-31')).toThrow(WorkshopAnswerError);
  });

  test('a list of packs is read, one week once', () => {
    const items = [
      { week: '2026-12-04', perTier: 10, builtAt: FRIDAY, tanks: 40 },
      { week: '2026-11-27', perTier: 10, builtAt: FRIDAY - 7 * 864e5, tanks: 38 },
      { week: '2026-11-27', perTier: 5, builtAt: 1, tanks: 1 },
    ];
    const read = readWorkshopPackList({ items });
    expect(read.map((p) => p.week)).toEqual(['2026-12-04', '2026-11-27']);
    expect(read[1]!.tanks).toBe(38);
  });

  test('a list that is not what the server says is refused whole', () => {
    expect(() => readWorkshopPackList({})).toThrow(WorkshopAnswerError);
    expect(() =>
      readWorkshopPackList({ items: [{ week: 'x', perTier: 1, builtAt: 1, tanks: 1 }] }),
    ).toThrow(WorkshopAnswerError);
    expect(() =>
      readWorkshopPackList({ items: [{ week: '2026-12-04', perTier: 0, builtAt: 1, tanks: 1 }] }),
    ).toThrow(WorkshopAnswerError);
  });

  test('a pack is read with its tiers and tanks as the server froze them', () => {
    const pack = readWorkshopPack(packAnswer());
    expect(pack.week).toBe('2026-12-04');
    expect(pack.tiers.map((t) => [t.tier, t.tanks.length])).toEqual([
      [1, 10],
      [2, 9],
      [4, 3],
    ]);
    expect(pack.tiers[0]!.tanks[0]).toEqual(packTank(1, { id: 't1-1' }));
  });

  test('a gap in the ranks is allowed (a removed tank); order and shape are not negotiable', () => {
    const gap = readWorkshopPack(
      packAnswer({ tiers: [{ tier: 1, tanks: [packTank(1), packTank(3)] }] }),
    );
    expect(gap.tiers[0]!.tanks.map((t) => t.rank)).toEqual([1, 3]);
    const bad: Record<string, unknown>[] = [
      { tiers: [tierOf(2, 1), tierOf(1, 1)] }, // tiers out of order
      { tiers: [tierOf(1, 1), tierOf(1, 1)] }, // a tier twice
      { tiers: [{ tier: 1, tanks: [packTank(2), packTank(1)] }] }, // ranks out of order
      { tiers: [{ tier: 9, tanks: [] }] }, // no such tier
      { tiers: [{ tier: 1, tanks: [packTank(1, { code: 5 })] }] },
      { tiers: [{ tier: 1, tanks: [packTank(1, { id: 'no good id' })] }] },
      { tiers: 'none' },
      { week: 'soon' },
      { tiers: [{ tier: 1, tanks: [packTank(1), packTank(2, { id: 'tank-1' })] }] }, // a tank twice
      { tiers: [tierOf(1, 1), { tier: 2, tanks: [packTank(1, { id: 't1-1' })] }] }, // twice, in two tiers
      { builtAt: 8.64e15 + 1 }, // a time no date can hold
    ];
    for (const change of bad)
      expect(() => readWorkshopPack(packAnswer(change))).toThrow(WorkshopAnswerError);
  });

  test('a deleted publisher is read as none, and a half publisher is refused', () => {
    const none = readWorkshopPack(
      packAnswer({
        tiers: [{ tier: 1, tanks: [packTank(1, { publisher: { id: null, handle: null } })] }],
      }),
    );
    expect(none.tiers[0]!.tanks[0]!.publisher).toEqual({ id: null, handle: null });
    expect(() =>
      readWorkshopPack(
        packAnswer({
          tiers: [{ tier: 1, tanks: [packTank(1, { publisher: { id: 'x', handle: null } })] }],
        }),
      ),
    ).toThrow(WorkshopAnswerError);
  });
});

describe('the client reads packs', () => {
  const json = (body: unknown, init: ResponseInit = {}) =>
    new Response(JSON.stringify(body), { status: 200, ...init });
  const client = (answer: (url: URL) => Response) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return answer(new URL(String(input)));
    }) as typeof fetch;
    return {
      calls,
      client: createWorkshopClient({ baseUrl: 'https://api.example', fetch: fetcher }),
    };
  };

  test('the list and one pack are plain GETs of their own addresses', async () => {
    const t = client((url) =>
      url.pathname === '/packs'
        ? json({ items: [{ week: '2026-12-04', perTier: 10, builtAt: FRIDAY, tanks: 22 }] })
        : json(packAnswer()),
    );
    expect((await t.client.packs()).map((p) => p.week)).toEqual(['2026-12-04']);
    expect((await t.client.pack('2026-12-04')).tiers).toHaveLength(3);
    expect(t.calls.map((c) => c.url)).toEqual([
      'https://api.example/packs',
      'https://api.example/packs/2026-12-04',
    ]);
    for (const call of t.calls) {
      expect(call.init.method).toBe('GET');
      expect(call.init.credentials).toBe('omit');
    }
  });

  test('a pack of another week than the one asked for is not shown', async () => {
    const t = client(() => json(packAnswer({ week: '2026-11-27' })));
    await expect(t.client.pack('2026-12-04')).rejects.toMatchObject({ kind: 'bad-answer' });
  });

  test('a week with no pack is not-found, a bad date never leaves the game', async () => {
    const t = client(() => new Response('{}', { status: 404 }));
    await expect(t.client.pack('2026-12-04')).rejects.toMatchObject({ kind: 'not-found' });
    await expect(t.client.pack('2026-02-31')).rejects.toBeInstanceOf(WorkshopError);
    expect(t.calls).toHaveLength(1);
  });
});

describe('the addresses of the packs', () => {
  test('/workshop/packs is this week, /workshop/packs/<date> is that pack (decision 111)', () => {
    expect(parseWorkshopPlace('/workshop/packs')).toEqual({ page: 'packs', week: null });
    expect(parseWorkshopPlace('/workshop/packs/')).toEqual({ page: 'packs', week: null });
    expect(parseWorkshopPlace('/workshop/packs/2026-12-11')).toEqual({
      page: 'packs',
      week: '2026-12-11',
    });
  });

  test('a date that is none, or a longer path, is no place', () => {
    for (const bad of [
      '/workshop/packs/2026-02-31',
      '/workshop/packs/week-49',
      '/workshop/packs/2026-12-11/extra',
      '/workshop/packs/2026-12-11/',
    ])
      expect(parseWorkshopPlace(bad), bad).toEqual(
        bad.endsWith('/') ? { page: 'packs', week: '2026-12-11' } : null,
      );
  });

  test('each place has one spelling, and a tail read and written again is the same', () => {
    expect(workshopTail({ page: 'packs', week: null })).toBe('/packs');
    expect(workshopTail({ page: 'packs', week: '2026-12-11' })).toBe('/packs/2026-12-11');
    for (const tail of ['/packs', '/packs/2026-12-11'])
      expect(workshopTail(workshopPlaceOf(tail))).toBe(tail);
    expect(canonicalWorkshopTail('/workshop/packs/2026-12-11/', '?x=1')).toBe('/packs/2026-12-11');
    expect(placeFilters({ page: 'packs', week: null })).toBeNull();
  });
});

describe('what the page says', () => {
  test('the ISO week number of a pack: 2026-12-04 is week 49', () => {
    expect(isoWeekNumber('2026-12-04')).toBe(49);
    expect(isoWeekNumber('2026-11-27')).toBe(48);
    expect(isoWeekNumber('2027-01-01')).toBe(53);
    expect(isoWeekNumber('2027-01-08')).toBe(1);
    expect(weekTitle('2026-12-11')).toBe('Week 50');
  });

  test('dates read as the mockup does', () => {
    expect(shortDate('2026-11-06')).toBe('6 Nov');
    expect(longDate('2026-12-04')).toBe('Fri 4 Dec 2026');
    expect(builtText(FRIDAY)).toBe('built Fri 4 Dec 2026, 06:00 UTC');
    expect(packPath('2026-12-04')).toBe('/workshop/packs/2026-12-04');
  });

  test('the ribbon holds every week, the oldest on the left and this week on the right', () => {
    const packs = ['2026-12-04', '2026-11-27', '2026-11-20', '2026-11-13'].map((week) => ({
      week,
    }));
    const ribbon = ribbonOf(packs, '2026-11-20');
    expect(ribbon.map((c) => c.week)).toEqual([
      '2026-11-13',
      '2026-11-20',
      '2026-11-27',
      '2026-12-04',
    ]);
    expect(ribbon.map((c) => c.note)).toEqual(['13 Nov', '20 Nov', '27 Nov', 'this week']);
    expect(ribbon.filter((c) => c.shown).map((c) => c.week)).toEqual(['2026-11-20']);
    expect(ribbon.filter((c) => c.latest).map((c) => c.week)).toEqual(['2026-12-04']);
    // Not just five weeks: every earlier week is a chip (decision 139).
    const many = Array.from({ length: 60 }, (_, i) => ({
      week: new Date(Date.UTC(2026, 0, 2) + i * 7 * 864e5).toISOString().slice(0, 10),
    }));
    expect(ribbonOf(many, null)).toHaveLength(60);
    expect(ribbonOf([], null)).toEqual([]);
  });

  test('the shown week is the address\'s or the newest; "Back to this week" is for an earlier one', () => {
    const packs = [{ week: '2026-11-27' }, { week: '2026-12-04' }, { week: '2026-11-20' }];
    expect(shownWeek(packs, null)).toBe('2026-12-04');
    expect(shownWeek(packs, '2026-11-20')).toBe('2026-11-20');
    expect(shownWeek([], null)).toBeNull();
    expect(isEarlierWeek(packs, '2026-12-04')).toBe(false);
    expect(isEarlierWeek(packs, '2026-11-20')).toBe(true);
    expect(isEarlierWeek([], '2026-11-20')).toBe(false);
  });

  test('the poster has a column for every tier, the first seven tanks and "+ n more"', () => {
    const columns = columnsOf(readWorkshopPack(packAnswer()));
    expect(columns.map((c) => c.tier)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(columns[0]!.first).toHaveLength(COLUMN_ROWS);
    expect(columns[0]!.more).toBe(3);
    expect(columns[0]!.count).toBe('10 tanks');
    expect(columns[0]!.thin).toBe(false);
    // Fewer than the pack's setting: a thin tier, named so.
    expect(columns[1]!.count).toBe('9 tanks · thin tier');
    expect(columns[1]!.thin).toBe(true);
    // A tier with no tank is an empty column, not a missing one.
    expect(columns[2]!.tanks).toEqual([]);
    expect(columns[2]!.count).toBe('No tanks');
    expect(columns[2]!.thin).toBe(false);
    expect(columns[3]!.more).toBe(0);
    expect(tanksText(1)).toBe('1 tank');
  });

  test("the facts say how the pack is made, from the pack's own setting", () => {
    const text = packFacts({ perTier: 12, builtAt: FRIDAY });
    expect(text).toContain('up to 12 per tier');
    expect(text).toContain('past 7 days');
    expect(text).toContain('usable as an enemy');
  });
});
