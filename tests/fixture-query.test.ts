import { expect, test } from 'bun:test';
import { parseFixtureField, parseFixtureQuery } from '../tools/fixtures/query';

test('no query: no fixture and nothing pinned', () => {
  expect(parseFixtureQuery('')).toEqual({});
});

test('fixture= names the fixture', () => {
  expect(parseFixtureQuery('?fixture=svg-masks')).toEqual({ fixture: 'svg-masks' });
});

test('reducedMotion=1|0 forces it, anything else follows the device', () => {
  expect(parseFixtureQuery('?reducedMotion=1').reducedMotion).toBe(true);
  expect(parseFixtureQuery('?reducedMotion=0').reducedMotion).toBe(false);
  expect(parseFixtureQuery('?reducedMotion=yes')).not.toHaveProperty('reducedMotion');
  expect(parseFixtureQuery('')).not.toHaveProperty('reducedMotion');
});

test('renderTime= pins the clock, anything else leaves it running', () => {
  expect(parseFixtureQuery('?renderTime=1000').renderTime).toBe(1000);
  expect(parseFixtureQuery('?renderTime=0').renderTime).toBe(0);
  for (const bad of ['', '?renderTime=', '?renderTime=x', '?renderTime=-1'])
    expect(parseFixtureQuery(bad)).not.toHaveProperty('renderTime');
});

test('field= is col,row', () => {
  expect(parseFixtureField('?field=60,0')).toEqual({ col: 60, row: 0 });
  expect(parseFixtureField('?field=-3,12')).toEqual({ col: -3, row: 12 });
  for (const bad of ['', '?field=', '?field=60', '?field=a,b', '?field=1.5,2'])
    expect(parseFixtureField(bad)).toBeNull();
});

test('an empty fixture name is no fixture', () => {
  expect(parseFixtureQuery('?fixture=')).toEqual({});
});
