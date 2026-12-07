// The app frame's addresses (docs/v2-plan.md, section 4, "One app frame"): which address each
// screen of the frame has, and what the browser's Back and Forward may do. Pure data, no browser.

/** The screens the frame switches between. The menu and a run share one address. */
export type FrameScreen = 'menu' | 'game' | 'creator' | 'library' | 'viewer' | 'arena';
export type FrameAddress = '/' | '/editor' | '/library' | '/arena';

/** What Back or Forward does when the address changes under the frame. */
export type PopAction =
  | 'none' // the address already belongs to the screen shown
  | 'open-menu' // from My tanks or the arena to the menu
  | 'open-library' // to My tanks
  | 'open-editor' // to a new tank in the editor
  | 'open-arena' // to the test arena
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
};

/** What shows an address's area from outside it; the menu's own address is `open-menu`. */
const OPEN: Record<Exclude<FrameAddress, '/'>, 'open-editor' | 'open-library' | 'open-arena'> = {
  '/editor': 'open-editor',
  '/library': 'open-library',
  '/arena': 'open-arena',
};

export function addressOf(screen: FrameScreen): FrameAddress {
  return ADDRESS[screen];
}

/**
 * The frame address a path belongs to, or null for a path the frame has no area for.
 * Only the path counts: a query or hash on the address never changes the area.
 */
export function parseAddress(pathname: string): FrameAddress | null {
  const bare = pathname.split(/[?#]/, 1)[0];
  const path = bare.length > 1 ? bare.replace(/\/+$/, '') : bare;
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
 * The development switch of the new editor, as it is spelled in an address (`/editor?layout=new`,
 * `core/editor-layout.ts`). It goes away with the switch (step 9, row E21).
 */
export const NEW_EDITOR_SWITCH = 'layout=new';

/**
 * The address as written to the browser: the path, and the tank the editor or arena shows. An id
 * can hold any character (an imported file chooses it), so it is escaped: `A+B` would read back as
 * `A B`. While the new editor is shown (`newEditor`), the editor's address keeps the switch that
 * asked for it, so a reload returns to the same editor and the same tank.
 */
export function addressText(
  address: FrameAddress,
  tank: string | null = null,
  newEditor = false,
): string {
  const query: string[] = [];
  if (newEditor && address === '/editor') query.push(NEW_EDITOR_SWITCH);
  if (tank !== null && (address === '/editor' || address === '/arena'))
    query.push(`tank=local:${encodeURIComponent(tank)}`);
  return query.length > 0 ? `${address}?${query.join('&')}` : address;
}

/** The screen a freshly loaded page shows once the start screen is done. */
export function entryScreen(pathname: string): 'menu' | 'creator' | 'library' | 'arena' {
  const address = parseAddress(pathname);
  if (address === '/editor') return 'creator';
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
