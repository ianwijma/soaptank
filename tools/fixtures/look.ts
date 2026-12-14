import type { Look } from '../../src/game/core/types';

/**
 * The fixtures page reads `?fixture=<name>&look=classic|new` from its address. An unknown or
 * missing look is the classic one: the page without a query renders as it always did.
 * `&light=0..1` pins the world light (a number outside 0..1 or not a number is ignored), so a
 * frame does not depend on the map.
 */
export function parseFixtureQuery(search: string): {
  fixture?: string;
  look: Look;
  light?: number;
} {
  const query = new URLSearchParams(search);
  const fixture = query.get('fixture');
  const raw = query.get('light');
  const light = raw === null || raw.trim() === '' ? NaN : Number(raw);
  return {
    ...(fixture ? { fixture } : {}),
    look: query.get('look') === 'new' ? 'new' : 'classic',
    ...(light >= 0 && light <= 1 ? { light } : {}),
  };
}
