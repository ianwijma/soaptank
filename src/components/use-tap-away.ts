import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * The touch side of what a mouse does by hovering: a tap shows it, it stays when the finger lifts,
 * and a press outside `inside` hides it (`close`). The caller keeps its `pointerleave` for a mouse
 * only. Any press counts, a mouse's too: on a touch laptop a mouse closes what a finger opened,
 * though the pointer was never over it to leave it.
 */
export function useTapAway(inside: RefObject<Element | null>, open: boolean, close: () => void) {
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  }, [close]);
  // A layout effect: listening from the moment what it closes is on screen, even on a busy page.
  useLayoutEffect(() => {
    if (!open) return;
    const down = (event: PointerEvent) => {
      if (!inside.current?.contains(event.target as Node)) latest.current();
    };
    // Capture: a control that is tapped instead still gets its own event.
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [inside, open]);
}
