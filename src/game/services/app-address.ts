import { parseAddress, type FrameAddress } from '../core/app-frame';

// The browser side of the app frame's addresses (docs/architecture.md, "App frame and addresses").
// The native history API changes the address without loading anything; Next.js keeps its router
// in step with it, and the frame in the route group's layout stays mounted. What to write and
// when is decided by the sequencer in `core/app-history.ts`; this file only touches the browser.
//
// Every entry the frame writes carries its own running index in `history.state`. The state is
// always a fresh object holding only the frame's key: Next.js's patched pushState/replaceState
// copy their private state (`__NA`, the router tree) into it and update the router's URL. A
// state object that already carries `__NA` (such as `history.state` itself) is taken for one of
// Next's own writes and skips that URL update, which left `usePathname` stale.

const KEY = 'soapTankFrameEntry';

/** The frame's index of the entry the browser is on, or null for an entry it never wrote. */
export function entryIndex(state: unknown = window.history.state): number | null {
  const value = (state as Record<string, unknown> | null)?.[KEY];
  return typeof value === 'number' ? value : null;
}

/** The frame address the page shows now (from the path only), or null for a path with no area. */
export function currentAddress(): FrameAddress | null {
  return parseAddress(window.location.pathname);
}

/** Mark the current entry with its index. Only the state changes: the address stays. */
export function stampEntry(index: number) {
  window.history.replaceState({ [KEY]: index }, '');
}

/** A new history entry with `index`, so the browser's Back button returns to the area left behind. */
export function pushAddress(address: FrameAddress, index: number) {
  // An entry the page was loaded on, or the user made, has no index yet; the new one follows it.
  if (entryIndex() === null) stampEntry(index - 1);
  window.history.pushState({ [KEY]: index }, '', address);
}

/**
 * How long our own `history.go` may take to deliver its popstate. The browser fires none when
 * the move goes nowhere (a distance past either end), so the shell waits this long and then
 * tells the sequencer the undo is lost.
 */
export const UNDO_LOST_MS = 1000;

/** Put the browser on another entry of the frame (negative: Back, positive: Forward). */
export function travel(delta: number) {
  window.history.go(delta);
}

/** Call `onChange` when Back or Forward lands on another entry; returns the way to stop. */
export function listenToAddress(
  onChange: (address: FrameAddress | null, index: number | null) => void,
) {
  const listener = (event: PopStateEvent) => onChange(currentAddress(), entryIndex(event.state));
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}
