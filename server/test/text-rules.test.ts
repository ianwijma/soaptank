import { describe, expect, test } from 'bun:test';
import { nameFilterHit, type FilterLists } from '../src/name-filter';
import {
  CHANGE_NOTE_MAX,
  HANDLE_MAX,
  TANK_NAME_MAX,
  checkChangeNote,
  checkHandle,
  checkTankName,
} from '../src/text-rules';

// The filter tests use lists of their own, so editing the real lists breaks no test.
const LISTS: FilterLists = {
  anywhere: ['zorble'],
  words: ['grim', 'ox'],
  reserved: ['owner', 'deleteduser'],
};
const hit = (text: string, kind: 'handle' | 'tank' = 'tank') => nameFilterHit(text, kind, LISTS);

describe('the name filter', () => {
  test('a term of the first list is found anywhere, whatever the case, spacing or look-alikes', () => {
    for (const text of [
      'zorble',
      'ZORBLE',
      'xxzorblexx',
      'z o r b l e',
      'z0rbl3',
      'Zörble',
      'zzzorrrble',
    ])
      expect(hit(text), text).toBe(true);
  });

  test('a term of the second list is found only as a whole word', () => {
    expect(hit('grim')).toBe(true);
    expect(hit('The Grim Reaper')).toBe(true);
    expect(hit('grim_tank')).toBe(true);
    expect(hit('Grimsby')).toBe(false);
    expect(hit('ox')).toBe(true);
    expect(hit('Boxer')).toBe(false);
    expect(hit('Foxtrot')).toBe(false);
    // Spaced out letters are the term only when they are the whole name.
    expect(hit('g r i m')).toBe(true);
    expect(hit('g r i m reaper')).toBe(false);
  });

  test('a reserved name is for handles only, read with the spaces taken out', () => {
    expect(hit('Owner', 'handle')).toBe(true);
    expect(hit('0wner', 'handle')).toBe(true);
    expect(hit('Deleted user', 'handle')).toBe(true);
    expect(hit('deleted  user', 'handle')).toBe(true);
    expect(hit('Owner', 'tank')).toBe(false);
    expect(hit('Owner of the field', 'handle')).toBe(false);
  });

  test('an honest name is not caught, and an empty one is not either', () => {
    for (const text of ['Soap Tank Mk. II', 'Bubble Buster', 'ÅÄÖ', '😀 Smiley', '', '12345'])
      expect(hit(text), text).toBe(false);
  });

  test('the starting lists refuse the plain cases and let the Scunthorpe cases through', () => {
    expect(nameFilterHit('Shit', 'tank')).toBe(true);
    expect(nameFilterHit('sh1t', 'tank')).toBe(true);
    expect(nameFilterHit('Shiitake Mushroom', 'tank')).toBe(false);
    expect(nameFilterHit('Moderator', 'handle')).toBe(true);
    expect(nameFilterHit('M o d e r a t o r', 'handle')).toBe(true);
    expect(nameFilterHit('Deleted user', 'handle')).toBe(true);
    expect(nameFilterHit('Moderator tank', 'handle')).toBe(false);
    expect(nameFilterHit('Class Act', 'tank')).toBe(false);
  });
});

describe('the name filter: the cases of the second review', () => {
  const doubled: FilterLists = { anywhere: ['bubble'], words: [], reserved: [] };
  const hitDoubled = (text: string) => nameFilterHit(text, 'tank', doubled);

  test('a letter the term doubles must be doubled; a repeated letter is still the term', () => {
    expect(hitDoubled('bubble')).toBe(true);
    expect(hitDoubled('buuubbbble')).toBe(true);
    expect(hitDoubled('buble')).toBe(false);
    // The real list: "Nigeria" and "Niger" are not the term, and spelling it out is.
    expect(nameFilterHit('Nigeria', 'tank')).toBe(false);
    expect(nameFilterHit('Niger', 'tank')).toBe(false);
    expect(nameFilterHit('niiigger', 'tank')).toBe(true);
  });

  test('a term spelled out one letter at a time is found, with repeats, but two words stay two', () => {
    expect(hit('z o r r b l e')).toBe(true);
    expect(hit('z-o-r-b-l-e')).toBe(true);
    expect(hit('Zor Ble')).toBe(false);
    expect(nameFilterHit('Who Reads', 'tank')).toBe(false);
    expect(nameFilterHit('Glass Hole', 'tank')).toBe(false);
  });

  test('a term inside an honest word is not caught when it is a whole-word term', () => {
    expect(nameFilterHit('The Therapist', 'tank')).toBe(false);
    expect(nameFilterHit('Ignazio', 'tank')).toBe(false);
    expect(nameFilterHit('Nazi', 'tank')).toBe(true);
    expect(nameFilterHit('Rapist', 'tank')).toBe(true);
  });

  test('a character that shows as nothing is dropped, and a look-alike letter is the letter', () => {
    expect(hit('zorㅤble')).toBe(true);
    expect(hit('zor️ble')).toBe(true);
    expect(hit('zor͏ble')).toBe(true);
    expect(hit('оwner', 'handle')).toBe(true); // Cyrillic o
    expect(hit('zоrble')).toBe(true);
  });
});

describe('a tank name (decision 123)', () => {
  test('is trimmed, kept as it is otherwise, and at most 24 characters', () => {
    expect(checkTankName('  Pops  ')).toEqual({ ok: true, value: 'Pops' });
    expect(checkTankName('x'.repeat(TANK_NAME_MAX))).toMatchObject({ ok: true });
    expect(checkTankName('x'.repeat(TANK_NAME_MAX + 1))).toMatchObject({
      ok: false,
      error: 'name_too_long',
    });
  });

  test('is counted in characters, not bytes: 24 emoji are allowed, 25 are not', () => {
    expect(checkTankName('😀'.repeat(24))).toMatchObject({ ok: true });
    expect(checkTankName('😀'.repeat(25))).toMatchObject({ ok: false, error: 'name_too_long' });
  });

  test('is put in one form: the same text typed two ways is one name', () => {
    expect(checkTankName('é')).toEqual({ ok: true, value: 'é' });
  });

  test('refuses nothing, anything that is not text, and bad characters', () => {
    expect(checkTankName('')).toMatchObject({ ok: false, error: 'name_empty' });
    expect(checkTankName('   ')).toMatchObject({ ok: false, error: 'name_empty' });
    for (const bad of [null, undefined, 5, {}, ['a']])
      expect(checkTankName(bad)).toMatchObject({ ok: false, error: 'name_not_text' });
    for (const bad of [
      'a\nb',
      'a\tb',
      'a b',
      'a\u0000b',
      'a‮b', // right-to-left override
      'a​b', // zero-width space
      'a  b',
      'à̂̃̄̅b', // a stack of combining marks (one folds into the letter)
    ])
      expect(checkTankName(bad), JSON.stringify(bad)).toMatchObject({
        ok: false,
        error: 'name_characters',
      });
  });

  test('a huge input is refused at once', () => {
    expect(checkTankName('x'.repeat(100_000))).toMatchObject({ ok: false, error: 'name_too_long' });
  });

  test('a name that hits the filter is refused on the spot', () => {
    expect(checkTankName('shit')).toMatchObject({
      ok: false,
      field: 'name',
      error: 'name_refused',
    });
  });
});

describe('a handle (decision 121)', () => {
  test('is up to 32 characters and may hold single spaces', () => {
    expect(checkHandle('Ann the Brave')).toEqual({ ok: true, value: 'Ann the Brave' });
    expect(checkHandle('x'.repeat(HANDLE_MAX))).toMatchObject({ ok: true });
    expect(checkHandle('x'.repeat(HANDLE_MAX + 1))).toMatchObject({
      ok: false,
      error: 'handle_too_long',
    });
    expect(checkHandle(" Mr. O'Neil-Smith_2 ")).toEqual({ ok: true, value: "Mr. O'Neil-Smith_2" });
    expect(checkHandle('Zoë Ünal')).toMatchObject({ ok: true });
  });

  test('refuses what cannot be a name', () => {
    expect(checkHandle('')).toMatchObject({ ok: false, error: 'handle_empty' });
    expect(checkHandle(7)).toMatchObject({ ok: false, error: 'handle_not_text' });
    for (const bad of ['a  b', 'a\nb', '<b>x</b>', 'a/b', '😀', '...', '- -', 'a‮b', 'ann@home'])
      expect(checkHandle(bad), bad).toMatchObject({ ok: false, error: 'handle_characters' });
  });

  test('refuses a handle that shows as blank, starts with a mark, or hides a character', () => {
    for (const bad of ['ㅤ', 'ﾠ', '́Bob', 'Bob͏', 'Bob️', 'Bobᅟ'])
      expect(checkHandle(bad), JSON.stringify(bad)).toMatchObject({
        ok: false,
        error: 'handle_characters',
      });
  });

  test('puts a handle in compatibility form, so a full-width one is the plain one', () => {
    expect(checkHandle('Ｂｏｂ')).toEqual({ ok: true, value: 'Bob' });
  });

  test('refuses a handle that mixes Latin with Cyrillic or Greek, and allows a script of its own', () => {
    expect(checkHandle('Воb')).toMatchObject({ ok: false, error: 'handle_characters' });
    expect(checkHandle('Boβ')).toMatchObject({ ok: false, error: 'handle_characters' });
    expect(checkHandle('Ольга')).toMatchObject({ ok: true });
    expect(checkHandle('Σωκράτης 7')).toMatchObject({
      ok: true,
    });
  });

  test('refuses what the filter refuses, and the names of roles', () => {
    expect(checkHandle('Moderator')).toMatchObject({ ok: false, error: 'handle_refused' });
    expect(checkHandle('Deleted user')).toMatchObject({ ok: false, error: 'handle_refused' });
    expect(checkHandle('Soap Tank')).toMatchObject({ ok: false, error: 'handle_refused' });
  });
});

describe('a change note (decision 123)', () => {
  test('is optional: nothing, null and blank are all "no note"', () => {
    for (const none of [undefined, null, '', '   '])
      expect(checkChangeNote(none)).toEqual({ ok: true, value: null });
  });

  test('is up to 140 characters on one line', () => {
    expect(checkChangeNote(' More guns ')).toEqual({ ok: true, value: 'More guns' });
    expect(checkChangeNote('x'.repeat(CHANGE_NOTE_MAX))).toMatchObject({ ok: true });
    expect(checkChangeNote('x'.repeat(CHANGE_NOTE_MAX + 1))).toMatchObject({
      ok: false,
      error: 'change_note_too_long',
    });
    expect(checkChangeNote('line one\nline two')).toMatchObject({
      ok: false,
      error: 'change_note_characters',
    });
    expect(checkChangeNote(5)).toMatchObject({ ok: false, error: 'changeNote_not_text' });
  });

  test('is not run through the name filter: an offensive note is a report', () => {
    expect(checkChangeNote('shit')).toEqual({ ok: true, value: 'shit' });
  });
});
