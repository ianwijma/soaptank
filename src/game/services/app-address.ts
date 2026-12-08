import { addressText, parseAddress, parseAddressTank, type FrameAddress } from '../core/app-frame';
import { canonicalWorkshopTail } from '../core/workshop-address';

// The browser side of the app frame's addresses (docs/architecture.md, "App frame and addresses").
// The native history API changes the address without loading anything; Next.js keeps its router
// in step with it, and the frame in the route group's layout stays mounted. What to write and
// when is decided by the sequencer in `core/app-history.ts`; this file only touches the browser.
//
// The frame pushes entries. It rewrites one only when the browser stands on an entry the frame did
// not write that names a tank the frame does not show (a link to a tank that is gone, an older
// entry of another tank), so that Back does not stop on it. It never moves through the history
// itself. Entries carry no state of the frame's own: `null` is what Next.js's patched `pushState`
// documents. It makes a state object of its own, copies its private state (`__NA`, the router
// tree) into it and updates the router's URL. A state object that already carries `__NA` (such
// as `history.state` itself) is taken for one of Next's own writes and skips that URL update,
// which left `usePathname` stale.

/** The frame address the page shows now (from the path only), or null for a path with no area. */
export function currentAddress(): FrameAddress | null {
  return parseAddress(window.location.pathname);
}

/**
 * The key of the tank the address names (a library tank, `?tank=local:<id>`, or a workshop tank,
 * `?tank=<id>[&version=<n>]`; see `parseAddressTank`), only on the editor's and the arena's
 * address. In the workshop area the same slot holds the tail of the address in its one spelling
 * (where in the area the page is), null for the list with no filters.
 */
export function currentTank(): string | null {
  const address = currentAddress();
  if (address === '/workshop')
    return canonicalWorkshopTail(window.location.pathname, window.location.search) || null;
  return address === '/editor' || address === '/arena'
    ? parseAddressTank(window.location.search, address === '/arena')
    : null;
}

/**
 * A new history entry, so the browser's Back button returns to the area left behind. The tank the
 * editor or arena shows goes into the address (`?tank=local:<id>`), so a reload returns to it.
 */
export function pushAddress(address: FrameAddress, tank: string | null = null) {
  window.history.pushState(null, '', addressText(address, tank));
}

/** The entry the browser stands on gets the address of what the frame shows; no new entry. */
export function replaceAddress(address: FrameAddress, tank: string | null = null) {
  window.history.replaceState(null, '', addressText(address, tank));
}

/** Call `onChange` when Back or Forward lands on another entry; returns the way to stop. */
export function listenToAddress(
  onChange: (address: FrameAddress | null, tank: string | null) => void,
) {
  const listener = () => onChange(currentAddress(), currentTank());
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}
