import type { Look } from '../../src/game/core/types';

/**
 * `?light=0..1`: the world light every fixture draws its background at, instead of the one its
 * world gives. Missing, empty or outside 0..1 is no override (null).
 */
export function parseFixtureLight(search: string): number | null {
  const text = new URLSearchParams(search).get('light');
  if (text === null || text.trim() === '') return null;
  const light = Number(text);
  return Number.isFinite(light) && light >= 0 && light <= 1 ? light : null;
}

/** `?field=col,row`: a field of the map, for the `world-light` fixture. Anything else is null. */
export function parseFixtureField(search: string): { col: number; row: number } | null {
  const match = /^\s*(-?\d+)\s*,\s*(-?\d+)\s*$/.exec(
    new URLSearchParams(search).get('field') ?? '',
  );
  return match ? { col: Number(match[1]), row: Number(match[2]) } : null;
}

/**
 * The fixtures page reads `?fixture=<name>&look=classic|new` from its address. An unknown or
 * missing look is the classic one: the page without a query renders as it always did.
 */
export function parseFixtureQuery(search: string): { fixture?: string; look: Look } {
  const query = new URLSearchParams(search);
  const fixture = query.get('fixture');
  return {
    ...(fixture ? { fixture } : {}),
    look: query.get('look') === 'new' ? 'new' : 'classic',
  };
}
