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
  | 'open-editor' // from the menu or My tanks to a new tank in the editor
  | 'request-exit' // the editor's own "Exit tank creator" request (its save/discard dialog)
  | 'close-picker' // the "load a tank" picker's own back
  | 'refuse'; // the screen cannot be entered from here: keep what is shown

/**
 * Whether the browser must be put back on the entry the frame shows. True when the screen stays
 * as it is (a refusal) or only asks a question first (the editor's dialog, the picker's back):
 * the traversal is undone with `history.go`, so no entry is ever rewritten.
 */
export function undoesTraversal(action: PopAction): boolean {
  return action === 'refuse' || action === 'request-exit' || action === 'close-picker';
}

/** How far `history.go` must travel to return from the entry Back/Forward reached to the shown one. */
export function undoDelta(shownIndex: number, reachedIndex: number): number {
  return shownIndex - reachedIndex;
}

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

/**
 * The frame address a path belongs to, or null for a path the frame has no area for.
 * Only the path counts: a query or hash on the address never changes the area.
 */
export function parseAddress(pathname: string): FrameAddress | null {
  const bare = pathname.split(/[?#]/, 1)[0];
  const path = bare.length > 1 ? bare.replace(/\/+$/, '') : bare;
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
  if (current === 'creator' || current === 'viewer') {
    // Only the address of the place the editor came from can take it back there, and only
    // through the same request as the editor's own buttons.
    if (!returnTo || addressOf(returnTo) !== target) return 'refuse';
    return current === 'viewer' ? 'close-picker' : 'request-exit';
  }
  // `/editor` with nothing else is a new tank (plan, section 4), from the menu or My tanks.
  if (current === 'library') return target === '/' ? 'open-menu' : 'open-editor';
  if (current === 'menu') return target === '/editor' ? 'open-editor' : 'open-library';
  return 'refuse'; // a run in progress
}
