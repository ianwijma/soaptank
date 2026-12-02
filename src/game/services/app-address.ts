import { parseAddress, type FrameAddress } from '../core/app-frame';

// The browser side of the app frame's addresses (docs/architecture.md, "App frame and addresses").
// The native history API changes the address without loading anything; Next.js keeps its router
// in step with it, and the frame in the route group's layout stays mounted. What to write and
// when is decided by the sequencer in `core/app-history.ts`; this file only touches the browser.
//
// The frame only ever pushes entries. It never rewrites one and never moves through the history
// itself. Entries carry no state of the frame's own: `null` is what Next.js's patched `pushState`
// documents. It makes a state object of its own, copies its private state (`__NA`, the router
// tree) into it and updates the router's URL. A state object that already carries `__NA` (such
// as `history.state` itself) is taken for one of Next's own writes and skips that URL update,
// which left `usePathname` stale.

/** The frame address the page shows now (from the path only), or null for a path with no area. */
export function currentAddress(): FrameAddress | null {
  return parseAddress(window.location.pathname);
}

/** A new history entry, so the browser's Back button returns to the area left behind. */
export function pushAddress(address: FrameAddress) {
  window.history.pushState(null, '', address);
}

/** Call `onChange` when Back or Forward lands on another entry; returns the way to stop. */
export function listenToAddress(onChange: (address: FrameAddress | null) => void) {
  const listener = () => onChange(currentAddress());
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}
