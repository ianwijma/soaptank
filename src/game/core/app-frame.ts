// The app frame's addresses (docs/v2-plan.md, section 4, "One app frame"): which address each
// screen of the frame has, and what the browser's Back and Forward may do. Pure data, no browser.

/** The screens the frame switches between. The menu and a run share one address. */
export type FrameScreen = 'menu' | 'game' | 'creator' | 'library' | 'viewer' | 'arena' | 'workshop';
export type FrameAddress = '/' | '/editor' | '/library' | '/arena' | '/workshop';

/** What Back or Forward does when the address changes under the frame. */
export type PopAction =
  | 'none' // the address already belongs to the screen shown
  | 'open-menu' // from My tanks or the arena to the menu
  | 'open-library' // to My tanks
  | 'open-editor' // to a new tank in the editor
  | 'open-arena' // to the test arena
  | 'open-workshop' // to the workshop, or to another place in it (its tail is the address's)
  | 'request-exit' // the editor's own "Exit tank creator" request (its save/discard dialog)
  | 'close-picker' // the "load a tank" picker's own back
  | 'refuse'; // the screen cannot be entered from here: keep what is shown

const ADDRESS: Record<FrameScreen, FrameAddress> = {
  menu: '/',
  game: '/',
  creator: '/editor',
  // The "load a tank" picker belongs to the editor and has no address of its own.
  viewer: '/editor',
  library: '/library',
  arena: '/arena',
  workshop: '/workshop',
};

/** What shows an address's area from outside it; the menu's own address is `open-menu`. */
const OPEN: Record<
  Exclude<FrameAddress, '/'>,
  'open-editor' | 'open-library' | 'open-arena' | 'open-workshop'
> = {
  '/editor': 'open-editor',
  '/library': 'open-library',
  '/arena': 'open-arena',
  '/workshop': 'open-workshop',
};

export function addressOf(screen: FrameScreen): FrameAddress {
  return ADDRESS[screen];
}

/**
 * The frame address a path belongs to, or null for a path the frame has no area for.
 * Only the path counts: a query or hash on the address never changes the area. Everything under
 * `/workshop` is the workshop's area (the place in it is the address's tail, `workshop-address.ts`).
 */
export function parseAddress(pathname: string): FrameAddress | null {
  const bare = pathname.split(/[?#]/, 1)[0];
  const path = bare.length > 1 ? bare.replace(/\/+$/, '') : bare;
  if (path === '/workshop' || path.startsWith('/workshop/')) return '/workshop';
  return path === '/' || Object.hasOwn(OPEN, path) ? (path as FrameAddress) : null;
}

/**
 * The tank an editor or arena address names (`?tank=local:<id>`, docs/v2-plan.md, section 4): the
 * id of a tank kept in the player's library, or null when the address names none. Anything after
 * `local:` is taken as the id, so a link with a wrong id finds nothing and says so. The other
 * spellings (`?tank=<id>`, with `version`) belong to the workshop and name no local tank.
 */
export function parseLocalTank(search: string): string | null {
  const value = new URLSearchParams(search).get('tank');
  return value?.startsWith('local:') && value.length > 'local:'.length
    ? value.slice('local:'.length)
    : null;
}

/**
 * The address as written to the browser: the path, and the tank the editor or arena shows. An id
 * can hold any character (an imported file chooses it), so it is escaped: `A+B` would read back as
 * `A B`.
 */
export function addressText(address: FrameAddress, tank: string | null = null): string {
  // In the workshop the "tank" the sequencer carries is the tail of the address: where in the
  // area the frame stands (`workshop-address.ts`), already in its one spelling.
  if (address === '/workshop') return `${address}${tank ?? ''}`;
  const query: string[] = [];
  if (tank !== null && (address === '/editor' || address === '/arena'))
    query.push(`tank=local:${encodeURIComponent(tank)}`);
  return query.length > 0 ? `${address}?${query.join('&')}` : address;
}

/** The screen a freshly loaded page shows once the start screen is done. */
export function entryScreen(
  pathname: string,
): 'menu' | 'creator' | 'library' | 'arena' | 'workshop' {
  const address = parseAddress(pathname);
  if (address === '/editor') return 'creator';
  if (address === '/workshop') return 'workshop';
  return address === '/library' ? 'library' : address === '/arena' ? 'arena' : 'menu';
}

/**
 * Decide what the frame does when Back or Forward lands on `target`.
 * `returnTo` is the screen the editor was opened from (null when no editor is open).
 * A path the frame does not know (`null`) is refused.
 */
export function popAction(
  current: FrameScreen,
  returnTo: FrameScreen | null,
  target: FrameAddress | null,
): PopAction {
  if (!target) return 'refuse';
  if (target === addressOf(current)) return 'none';
  if (current === 'creator' || current === 'viewer') {
    // Only the address of the place the editor came from can take it back there, and only
    // through the same request as the editor's own buttons.
    if (!returnTo || addressOf(returnTo) !== target) return 'refuse';
    return current === 'viewer' ? 'close-picker' : 'request-exit';
  }
  // `/editor` with nothing else is a new tank (plan, section 4). Nothing in the menu, My tanks or
  // the arena is lost by leaving, so each goes wherever the address says.
  if (current === 'game') return 'refuse'; // a run in progress
  return target === '/' ? 'open-menu' : OPEN[target];
}
