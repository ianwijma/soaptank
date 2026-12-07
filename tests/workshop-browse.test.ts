import { expect, test } from 'bun:test';
import { TIER_COUNT } from '../src/game/core/tiers';
import { NO_FILTERS } from '../src/game/core/workshop-address';
import { WORKSHOP_SORTS, WORKSHOP_TYPES } from '../src/game/core/workshop-api';
import {
  SORT_CHOICES,
  TIER_CHOICES,
  TYPE_CHOICES,
  countText,
  emptyText,
  failureText,
  scopeText,
} from '../src/game/core/workshop-browse';

// What the Browse page says in words: the choices of each filter and the messages.

test('the tier row starts with All, then every tier once (decision 107)', () => {
  expect(TIER_CHOICES[0]).toBe('all');
  expect(TIER_CHOICES.slice(1)).toEqual(Array.from({ length: TIER_COUNT }, (_, i) => i + 1));
});

test('the type choices are no filter, Player, Enemy and Both (decision 99)', () => {
  expect(TYPE_CHOICES.map((choice) => choice.value)).toEqual([null, ...WORKSHOP_TYPES]);
  expect(TYPE_CHOICES.map((choice) => choice.label)).toEqual(['Any', 'Player', 'Enemy', 'Both']);
});

test('every sort the API has is a choice, once', () => {
  expect(SORT_CHOICES.map((choice) => choice.value).sort()).toEqual([...WORKSHOP_SORTS].sort());
});

test('the count and its scope read as words', () => {
  expect(countText(0)).toBe('No tanks');
  expect(countText(1)).toBe('1 tank');
  expect(countText(1234)).toBe('1,234 tanks');
  expect(scopeText('all')).toBe('in all tiers');
  expect(scopeText(5)).toBe('in Tier 5');
});

test('an empty list says why: a search, a tier, or nothing published at all', () => {
  expect(emptyText({ ...NO_FILTERS, q: 'foam' }, 3).title).toBe('No tanks found');
  expect(emptyText(NO_FILTERS, 6).title).toBe('No tanks in Tier 6 yet');
  expect(emptyText(NO_FILTERS, 'all').title).toBe('No tanks yet');
});

test('a failed call says the workshop is out of reach, and that the game is not', () => {
  for (const kind of ['unreachable', 'server', 'bad-answer', null]) {
    expect(failureText(kind).title).toBe("The workshop can't be reached");
    expect(failureText(kind).body).toContain('work');
  }
  expect(failureText('off').title).toBe('The workshop is switched off');
});
