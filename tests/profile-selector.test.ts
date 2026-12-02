import { expect, test } from 'bun:test';
import {
  NO_EMPTY_SLOT,
  UNAVAILABLE_TEXT,
  canPlayWithoutSaving,
  formatPlayed,
  fullNotice,
  keepSelection,
  preselectedSlot,
  rowViews,
  summaryText,
  type SlotState,
} from '../src/game/core/profile-selector';

const ok = (slot: number, name = `P${slot}`): SlotState => ({
  slot,
  state: 'ok',
  summary: { name, lastPlayed: null, highestLevel: 2, savedTanks: 3 },
});
const empty = (slot: number): SlotState => ({ slot, state: 'empty' });
const broken = (slot: number): SlotState => ({ slot, state: 'broken', reason: 'newer' });
const unavailable = (slot: number): SlotState => ({ slot, state: 'unavailable' });
/** Six slots from a short description: o = ok, e = empty, b = broken, u = unavailable. */
const six = (pattern: string): SlotState[] =>
  [...pattern].map((c, i) => ({ o: ok, e: empty, b: broken, u: unavailable })[c]!(i + 1));

test('the last-used profile is preselected when it loads', () => {
  expect(preselectedSlot(six('ooeeee'), 2)).toBe(2);
  expect(preselectedSlot(six('eoeeee'), 2)).toBe(2);
  expect(preselectedSlot(six('boeeee'), 2)).toBe(2);
});

test('with nothing selected yet, the first profile that loads, else the first empty slot', () => {
  expect(preselectedSlot(six('eeoooe'), null)).toBe(3);
  expect(preselectedSlot(six('beooee'), null)).toBe(3);
  expect(preselectedSlot(six('beeeee'), null)).toBe(2);
  expect(preselectedSlot(six('ubuebb'), null)).toBe(4);
});

// Decided 2026-12-03: "If it is broken, it is marked and the player chooses another slot." A
// different profile is never picked for the player, even when another slot loads.
test('a last-used profile that is broken or unreadable preselects nothing: the player chooses', () => {
  expect(preselectedSlot(six('boeeee'), 1)).toBeNull(); // slot 2 loads, but it is not chosen for them
  expect(preselectedSlot(six('eebooo'), 3)).toBeNull();
  expect(preselectedSlot(six('uoeeee'), 1)).toBeNull(); // unreadable counts the same
  expect(preselectedSlot(six('ueeeee'), 1)).toBeNull(); // empty slots are not preselected here
  expect(preselectedSlot(six('bbbbbb'), 4)).toBeNull();
  expect(preselectedSlot(six('buuubb'), 1)).toBeNull();
});

test('a last-used slot that is empty (its profile was deleted elsewhere) counts as nothing selected', () => {
  expect(preselectedSlot(six('eeoeee'), 1)).toBe(3);
  expect(preselectedSlot(six('eeeeee'), 4)).toBe(1); // the first empty slot
});

test('nothing can be preselected when every slot is broken or unreadable', () => {
  expect(preselectedSlot(six('bbbbbb'), null)).toBeNull();
  expect(preselectedSlot(six('ubbubb'), null)).toBeNull();
  expect(preselectedSlot([], null)).toBeNull();
});

test('a slot the stored number does not name is nothing selected', () => {
  expect(preselectedSlot(six('eoeeee'), 9)).toBe(2);
});

test('the shown selection stays while it can be played and is chosen again when it cannot', () => {
  expect(keepSelection(six('ooeeee'), 2, 1)).toBe(2);
  expect(keepSelection(six('oeeeee'), 2, 1)).toBe(2); // an empty slot can be played too
  expect(keepSelection(six('obeeee'), 2, 1)).toBe(1); // it turned broken: the last used one
  expect(keepSelection(six('beoeee'), 1, 1)).toBeNull(); // the last used one is broken: they choose
  expect(keepSelection(six('beoeee'), 3, 1)).toBe(3); // what they chose stays
  expect(keepSelection(six('bbbbbb'), 1, 1)).toBeNull();
  expect(keepSelection(six('oeeeee'), null, null)).toBe(1);
});

test('the game starts without saving only when no slot can be read at all', () => {
  expect(canPlayWithoutSaving(six('uuuuuu'))).toBe(true);
  expect(canPlayWithoutSaving(six('uuuuub'))).toBe(false);
  expect(canPlayWithoutSaving(six('uuuuue'))).toBe(false);
  expect(canPlayWithoutSaving([])).toBe(false);
});

test('dates are plain, locale-free and follow the given time zone', () => {
  const noon = Date.UTC(2026, 11, 3, 12, 0, 0);
  expect(formatPlayed(noon)).toBe('3 Dec 2026');
  expect(formatPlayed(Date.UTC(2026, 0, 9, 23, 30, 0))).toBe('9 Jan 2026');
  // 23:30 UTC is already the next day an hour east, and still the same day an hour west.
  expect(formatPlayed(Date.UTC(2026, 11, 31, 23, 30, 0), 60)).toBe('1 Jan 2027');
  expect(formatPlayed(Date.UTC(2026, 11, 31, 23, 30, 0), -60)).toBe('31 Dec 2026');
  expect(formatPlayed(null)).toBe('never');
  expect(formatPlayed(Number.NaN)).toBe('never');
  expect(formatPlayed(Number.MAX_SAFE_INTEGER)).toBe('never'); // beyond what a Date can hold
});

test('the summary gives the highest level, the saved tanks and when it was played', () => {
  const when = Date.UTC(2026, 11, 3, 12);
  expect(summaryText({ highestLevel: 4, savedTanks: 2, lastPlayed: when })).toBe(
    'Level 4 · 2 saved tanks · Played 3 Dec 2026',
  );
  expect(summaryText({ highestLevel: 0, savedTanks: 1, lastPlayed: null })).toBe(
    'Level 0 · 1 saved tank · Never played',
  );
  expect(summaryText({ highestLevel: 0, savedTanks: 0, lastPlayed: null })).toBe(
    'Level 0 · 0 saved tanks · Never played',
  );
});

test('each state shows its own text, mark and actions', () => {
  const rows = rowViews([ok(1, 'Ian'), empty(2), broken(3), unavailable(4), empty(5), empty(6)]);
  const [good, blank, bad, blocked] = rows;
  expect(good).toMatchObject({
    title: 'Ian',
    label: 'Slot 1, Ian',
    mark: null,
    selectable: true,
    detail: 'Level 2 · 3 saved tanks · Never played',
  });
  expect(Object.entries(good.actions).filter(([, a]) => a)).toEqual([
    ['download', { enabled: true }],
    ['rename', { enabled: true }],
    ['duplicate', { enabled: true }],
    ['delete', { enabled: true }],
  ]);
  expect(blank).toMatchObject({ title: 'Slot 2', label: 'Slot 2', detail: 'Empty', mark: null });
  expect(blank.selectable).toBe(true);
  expect(Object.entries(blank.actions).filter(([, a]) => a)).toEqual([
    ['upload', { enabled: true }],
  ]);
  expect(bad).toMatchObject({
    label: 'Broken profile in slot 3',
    mark: 'BROKEN',
    selectable: false,
    detail: 'Made by a newer version of the game.',
  });
  expect(Object.entries(bad.actions).filter(([, a]) => a)).toEqual([
    ['download', { enabled: true }],
    ['delete', { enabled: true }],
  ]);
  expect(blocked).toMatchObject({
    detail: UNAVAILABLE_TEXT,
    mark: 'UNAVAILABLE',
    selectable: false,
  });
  expect(Object.values(blocked.actions).every((a) => a === null)).toBe(true);
});

test('a broken slot says why in one plain line, for each reason', () => {
  const detail = (reason: 'unreadable' | 'newer' | 'failed') =>
    rowViews([{ slot: 1, state: 'broken', reason }])[0].detail;
  expect(detail('unreadable')).toBe('This profile is unreadable.');
  expect(detail('newer')).toBe('Made by a newer version of the game.');
  expect(detail('failed')).toBe('It could not be upgraded.');
});

test('duplicate is disabled with its reason when no slot is empty; nothing offers an upload', () => {
  const full = six('ooobbu');
  const rows = rowViews(full);
  expect(rows[0].actions.duplicate).toEqual({ enabled: false, reason: NO_EMPTY_SLOT });
  expect(rows[2].actions.duplicate?.enabled).toBe(false);
  expect(rows.every((row) => row.actions.upload === null)).toBe(true);
  expect(fullNotice(full)).toBe(NO_EMPTY_SLOT);
  // Other actions stay.
  expect(rows[0].actions.delete).toEqual({ enabled: true });
  expect(rows[3].actions.download).toEqual({ enabled: true });
});

test('with an empty slot duplicate is enabled and there is no notice', () => {
  const some = six('ooeooo');
  expect(rowViews(some)[0].actions.duplicate).toEqual({ enabled: true });
  expect(fullNotice(some)).toBeNull();
  expect(fullNotice([])).toBeNull();
});

test('a profile name is shown as stored, whatever it holds', () => {
  const row = rowViews([ok(1, '  <b>x</b> "q" ')])[0];
  expect(row.title).toBe('  <b>x</b> "q" ');
  expect(row.label).toBe('Slot 1,   <b>x</b> "q" ');
});

test('profiles with the same name have different names for a screen reader and in the dialog', () => {
  const rows = rowViews([ok(1, 'Ian'), ok(2, 'Ian'), empty(3), broken(4), unavailable(5)]);
  expect(rows.map((row) => row.label)).toEqual([
    'Slot 1, Ian',
    'Slot 2, Ian',
    'Slot 3',
    'Broken profile in slot 4',
    'Unreadable slot 5',
  ]);
  expect(new Set(rows.map((row) => row.label)).size).toBe(rows.length);
});
