import { expect, test } from 'bun:test';
import { parseFixtureQuery } from '../tools/fixtures/look';

test('no query: no fixture, classic look', () => {
  expect(parseFixtureQuery('')).toEqual({ look: 'classic' });
});

test('the fixture and the new look come from the query', () => {
  expect(parseFixtureQuery('?fixture=svg-masks&look=new')).toEqual({
    fixture: 'svg-masks',
    look: 'new',
  });
});

test('an invalid look is classic', () => {
  expect(parseFixtureQuery('?look=neon').look).toBe('classic');
  expect(parseFixtureQuery('?look=').look).toBe('classic');
  expect(parseFixtureQuery('?look=classic').look).toBe('classic');
});

test('an empty fixture name is no fixture', () => {
  expect(parseFixtureQuery('?fixture=')).toEqual({ look: 'classic' });
});
