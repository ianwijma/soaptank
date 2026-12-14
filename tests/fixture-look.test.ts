import { expect, test } from 'bun:test';
import { parseFixtureField, parseFixtureLight, parseFixtureQuery } from '../tools/fixtures/look';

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

test('light= is a number from 0 to 1, anything else is no override', () => {
  expect(parseFixtureLight('?light=0')).toBe(0);
  expect(parseFixtureLight('?fixture=x&light=0.5&look=new')).toBe(0.5);
  expect(parseFixtureLight('?light=1')).toBe(1);
  for (const bad of ['', '?light=', '?light=2', '?light=-0.1', '?light=abc', '?look=new'])
    expect(parseFixtureLight(bad)).toBeNull();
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
