// The app frame's addresses (docs/v2-plan.md, section 4, "One app frame"): which address each
// screen of the frame has, and what the browser's Back and Forward may do. Pure data, no browser.

/** The screens the frame switches between. The menu and a run share one address. */
export type FrameScreen = 'menu' | 'game' | 'creator' | 'library' | 'viewer';
export type FrameAddress = '/' | '/editor' | '/library';

/** What Back or Forward does when the address changes under the frame. */
export type PopAction =
  | 'none' // the address already belongs to the screen shown
  | 'open-menu' // from My tanks to the menu
  | 'open-library' // from the menu to My tanks
  | 'open-editor' // from the menu to a new tank in the editor
  | 'exit-editor' // the editor's own exit, which returns where the editor came from
  | 'refuse'; // the screen cannot be entered from here: keep what is shown

const ADDRESS: Record<FrameScreen, FrameAddress> = {
  menu: '/',
  game: '/',
  creator: '/editor',
  // The "load a tank" picker belongs to the editor and has no address of its own.
  viewer: '/editor',
  library: '/library',
};

export function addressOf(screen: FrameScreen): FrameAddress {
  return ADDRESS[screen];
}

/** The frame address a path belongs to, or null for a path the frame has no area for. */
export function parseAddress(pathname: string): FrameAddress | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return path === '/' || path === '/editor' || path === '/library' ? path : null;
}

/** The screen a freshly loaded page shows once the start screen is done. */
export function entryScreen(pathname: string): 'menu' | 'creator' | 'library' {
  const address = parseAddress(pathname);
  return address === '/editor' ? 'creator' : address === '/library' ? 'library' : 'menu';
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
  if (current === 'creator' || current === 'viewer')
    // Only the address of the place the editor came from can take it back there.
    return returnTo && addressOf(returnTo) === target ? 'exit-editor' : 'refuse';
  if (current === 'library' && target === '/') return 'open-menu';
  if (current === 'menu') return target === '/editor' ? 'open-editor' : 'open-library';
  return 'refuse'; // a run in progress, or My tanks asked for the editor
}
