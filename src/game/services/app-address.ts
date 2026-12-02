import { parseAddress, type FrameAddress } from '../core/app-frame';

// The browser side of the app frame's addresses (docs/architecture.md, "App frame and addresses").
// The native history API changes the address without loading anything; Next.js keeps its router
// in step with it, and the frame in the root layout stays mounted.

/** The frame address the page shows now, or null for a path the frame has no area for. */
export function currentAddress(): FrameAddress | null {
  return parseAddress(window.location.pathname);
}

/** A new history entry, so the browser's Back button returns to the area left behind. */
export function pushAddress(address: FrameAddress) {
  window.history.pushState(window.history.state, '', address);
}

/** Correct the current entry without adding one. */
export function replaceAddress(address: FrameAddress) {
  window.history.replaceState(window.history.state, '', address);
}

/** Call `onChange` when Back or Forward lands on another entry; returns the way to stop. */
export function listenToAddress(onChange: (pathname: string) => void) {
  const listener = () => onChange(window.location.pathname);
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}
