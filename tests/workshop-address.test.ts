import { expect, test } from 'bun:test';
import { addressText, parseAddress } from '../src/game/core/app-frame';
import {
  BROWSE_PLACE,
  canonicalWorkshopTail,
  cleanSearch,
  NO_FILTERS,
  parseWorkshopPlace,
  placeFilters,
  workshopPlaceOf,
  workshopTail,
  type WorkshopPlace,
} from '../src/game/core/workshop-address';

// The places inside the workshop area and the one spelling of each (plan, section 4; decisions 3,
// 107 and 122). The frame carries the tail of the address beside the area; these tests pin what
// the tail is, so that an address that is read and written again is the same address.

const filters = (change: Partial<typeof NO_FILTERS> = {}) => ({ ...NO_FILTERS, ...change });

test('everything under /workshop is the workshop area; the place is the tail', () => {
  expect(parseAddress('/workshop')).toBe('/workshop');
  expect(parseAddress('/workshop/')).toBe('/workshop');
  expect(parseAddress('/workshop/tank/abc')).toBe('/workshop');
  expect(parseAddress('/workshop/user/p1?name=Ann')).toBe('/workshop');
  expect(parseAddress('/workshopx')).toBeNull();
  expect(parseAddress('/workshop-x/tank')).toBeNull();
});

test('the list: no filters is the empty tail, and each filter is a part of the query', () => {
  expect(parseWorkshopPlace('/workshop')).toEqual(BROWSE_PLACE);
  expect(workshopTail(BROWSE_PLACE)).toBe('');
  const place = parseWorkshopPlace('/workshop', '?tier=3&type=both&q=Foam%20Fort&sort=updated');
  expect(place).toEqual({
    page: 'browse',
    filters: { tier: 3, type: 'both', q: 'Foam Fort', sort: 'updated' },
  });
  expect(workshopTail(place!)).toBe('?tier=3&type=both&q=Foam%20Fort&sort=updated');
});

test('"All" is a tier of its own, and no tier in the address is a different thing (decisions 97 and 107)', () => {
  expect(parseWorkshopPlace('/workshop', '?tier=all')).toEqual({
    page: 'browse',
    filters: filters({ tier: 'all' }),
  });
  expect(workshopTail({ page: 'browse', filters: filters({ tier: 'all' }) })).toBe('?tier=all');
  expect(placeFilters(BROWSE_PLACE)!.tier).toBeNull();
});

test('a filter that means nothing is dropped, so a link with junk reads as the list', () => {
  for (const bad of ['?tier=0', '?tier=7', '?tier=2.5', '?tier=abc', '?tier=', '?tier=01']) {
    expect(parseWorkshopPlace('/workshop', bad), bad).toEqual(BROWSE_PLACE);
  }
  expect(parseWorkshopPlace('/workshop', '?type=any&sort=best&x=1&q=')).toEqual(BROWSE_PLACE);
  // The default sort is left out when written.
  expect(workshopTail({ page: 'browse', filters: filters({ sort: 'newest', tier: 2 }) })).toBe(
    '?tier=2',
  );
});

test('a search is cleaned: runs of space are one, no space at the ends, at most 64 characters', () => {
  expect(cleanSearch('  foam   fort  ')).toBe('foam fort');
  expect(cleanSearch('a'.repeat(100))).toHaveLength(64);
  expect(cleanSearch('   ')).toBe('');
  const place = parseWorkshopPlace('/workshop', '?q=%20%20foam%20%20fort');
  expect(workshopTail(place!)).toBe('?q=foam%20fort');
});

test('a cut never leaves half of an emoji, so writing the address cannot throw', () => {
  // 63 letters and an emoji (two UTF-16 units): the cut at 64 would split the pair.
  const text = `${'a'.repeat(63)}😀`;
  expect(cleanSearch(text)).toBe('a'.repeat(63));
  expect(canonicalWorkshopTail('/workshop', `?q=${encodeURIComponent(text)}`)).toBe(
    `?q=${'a'.repeat(63)}`,
  );
  const name = `${'a'.repeat(63)}😀`;
  expect(canonicalWorkshopTail('/workshop/user/abc', `?name=${encodeURIComponent(name)}`)).toBe(
    `/user/abc?name=${'a'.repeat(63)}`,
  );
  expect(workshopTail({ page: 'publisher', id: 'abc', name, filters: filters({}) })).toBe(
    `/user/abc?name=${'a'.repeat(63)}`,
  );
  // A pair that fits whole stays.
  expect(cleanSearch(`${'a'.repeat(62)}😀`)).toBe(`${'a'.repeat(62)}😀`);
});

test('a tank, and one version of it', () => {
  expect(parseWorkshopPlace('/workshop/tank/abc_DEF-1')).toEqual({
    page: 'tank',
    id: 'abc_DEF-1',
    version: null,
  });
  expect(parseWorkshopPlace('/workshop/tank/abc/version/3')).toEqual({
    page: 'tank',
    id: 'abc',
    version: 3,
  });
  expect(workshopTail({ page: 'tank', id: 'abc', version: null })).toBe('/tank/abc');
  expect(workshopTail({ page: 'tank', id: 'abc', version: 3 })).toBe('/tank/abc/version/3');
  // A tank has no filters; a query on it is not part of its address.
  expect(canonicalWorkshopTail('/workshop/tank/abc', '?tier=3')).toBe('/tank/abc');
});

test('an id or a version that is not one names no place', () => {
  for (const path of [
    '/workshop/tank',
    '/workshop/tank/',
    '/workshop/tank/a b',
    '/workshop/tank/%E0%A4%A',
    `/workshop/tank/${'a'.repeat(65)}`,
    '/workshop/tank/abc/version',
    '/workshop/tank/abc/version/0',
    '/workshop/tank/abc/version/01',
    '/workshop/tank/abc/version/-1',
    '/workshop/tank/abc/version/2/extra',
    '/workshop/tank/abc/other/2',
    '/workshop/nothing',
    '/workshop/user',
    '/workshop/user/a/b',
  ])
    expect(parseWorkshopPlace(path), path).toBeNull();
  expect(parseWorkshopPlace('/library')).toBeNull();
});

test('a publisher is addressed by id; the name is only shown and ignored (decision 122)', () => {
  const place = parseWorkshopPlace(
    '/workshop/user/p-1',
    '?name=Foam%20%20Wright&tier=all&sort=most-used',
  );
  expect(place).toEqual({
    page: 'publisher',
    id: 'p-1',
    name: 'Foam Wright',
    filters: filters({ tier: 'all', sort: 'most-used' }),
  });
  expect(workshopTail(place!)).toBe('/user/p-1?name=Foam%20Wright&tier=all&sort=most-used');
  expect(parseWorkshopPlace('/workshop/user/p-1')).toEqual({
    page: 'publisher',
    id: 'p-1',
    name: null,
    filters: NO_FILTERS,
  });
  // The page has no search box: a `q` in its address is not part of it.
  expect(canonicalWorkshopTail('/workshop/user/p-1', '?q=foam')).toBe('/user/p-1');
});

test('a tail is read back to the place it was written from, and written the same again', () => {
  const places: WorkshopPlace[] = [
    BROWSE_PLACE,
    {
      page: 'browse',
      filters: filters({ tier: 6, type: 'player', q: 'a&b=c#d', sort: 'most-used-recent' }),
    },
    { page: 'tank', id: 'abc', version: null },
    { page: 'tank', id: 'abc', version: 12 },
    { page: 'publisher', id: 'p1', name: 'Ann & Bob', filters: filters({ tier: 2 }) },
    { page: 'publisher', id: 'p1', name: null, filters: NO_FILTERS },
  ];
  for (const place of places) {
    const tail = workshopTail(place);
    expect(workshopPlaceOf(tail), tail).toEqual(place);
    expect(workshopTail(workshopPlaceOf(tail))).toBe(tail);
  }
  // No tail is the list; a tail that names nothing is the list too.
  expect(workshopPlaceOf(null)).toEqual(BROWSE_PLACE);
  expect(workshopPlaceOf('/nothing')).toEqual(BROWSE_PLACE);
});

test('the address written for the workshop is the area and the tail', () => {
  expect(addressText('/workshop')).toBe('/workshop');
  expect(addressText('/workshop', null)).toBe('/workshop');
  expect(addressText('/workshop', '/tank/abc/version/2')).toBe('/workshop/tank/abc/version/2');
  expect(addressText('/workshop', '?tier=3&type=both')).toBe('/workshop?tier=3&type=both');
  // The editor's and the arena's tank is still the tank, and the menu takes none.
  expect(addressText('/editor', 'x')).toBe('/editor?tank=local:x');
  expect(addressText('/', '/tank/abc')).toBe('/');
});

test('the canonical tail of a page is what the frame compares with what it shows', () => {
  expect(canonicalWorkshopTail('/workshop', '')).toBe('');
  expect(canonicalWorkshopTail('/workshop/', '?x=1&sort=newest')).toBe('');
  expect(canonicalWorkshopTail('/workshop', '?sort=updated&tier=2')).toBe('?tier=2&sort=updated');
  expect(canonicalWorkshopTail('/workshop/tank/%61bc', '')).toBe('/tank/abc');
  expect(canonicalWorkshopTail('/workshop/nothing', '?tier=2')).toBe('');
});
