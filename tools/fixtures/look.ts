import type { Look } from '../../src/game/core/types';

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
