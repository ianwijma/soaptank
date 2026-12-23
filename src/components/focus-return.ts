/** Marks the control that takes the focus when a dialog closes and the control that opened it is gone. */
export const FOCUS_FALLBACK_ATTRIBUTE = 'data-focus-fallback';

/** The parts of an element that the choice needs (a test brings its own). */
export interface FocusTarget {
  isConnected: boolean;
}

/**
 * Where the focus goes when a dialog closes: back to the element that had it when the dialog
 * opened, but only while that element is still on the page. When it is gone (the loading screen's
 * "Report a problem" button, replaced by Play when loading finished under the open report), the
 * page's marked fallback takes it (`FOCUS_FALLBACK_ATTRIBUTE`), else nobody.
 */
export function focusAfterDialog<T extends FocusTarget>(
  previous: T | null | undefined,
  findFallback: () => T | null,
): T | null {
  if (previous?.isConnected) return previous;
  return findFallback();
}
