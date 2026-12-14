import { expect, test } from 'bun:test';
import { parseFixtureField, parseFixtureQuery } from '../tools/fixtures/look';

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

test('field= is col,row', () => {
  expect(parseFixtureField('?field=60,0')).toEqual({ col: 60, row: 0 });
  expect(parseFixtureField('?field=-3,12')).toEqual({ col: -3, row: 12 });
  for (const bad of ['', '?field=', '?field=60', '?field=a,b', '?field=1.5,2'])
    expect(parseFixtureField(bad)).toBeNull();
});

test('an empty fixture name is no fixture', () => {
  expect(parseFixtureQuery('?fixture=')).toEqual({ look: 'classic' });
});
