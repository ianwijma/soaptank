/**
 * The draw size the page starts with: how many CSS pixels one stage pixel covers when the window
 * has room. The pure rule arrives with the view-layout pull request (`core/draw-size.ts`) and
 * replaces this module; until then these two numbers and the rule live here and nowhere else.
 *
 * `globals.css` repeats the rule as the media query that sets `--draw-size` for the first paint
 * (before this runs); `tests/default-draw-size.test.ts` keeps the two equal.
 */
export const DESKTOP_DRAW_SIZE = 2;
export const PHONE_DRAW_SIZE = 1;
/** A phone's shorter screen side is under this many CSS pixels. */
export const PHONE_SHORT_SIDE = 600;

export interface DeviceShape {
  /** The primary pointer is coarse (a finger). */
  coarsePointer: boolean;
  screenWidth: number;
  screenHeight: number;
}

/** A phone: a coarse primary pointer and a shorter screen side under `PHONE_SHORT_SIDE`. */
export function isPhone(device: DeviceShape): boolean {
  return (
    device.coarsePointer && Math.min(device.screenWidth, device.screenHeight) < PHONE_SHORT_SIDE
  );
}

export function defaultDrawSize(device: DeviceShape): number {
  return isPhone(device) ? PHONE_DRAW_SIZE : DESKTOP_DRAW_SIZE;
}

/** The draw size for the device this page runs on. Browser only. */
export function deviceDrawSize(): number {
  return defaultDrawSize({
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
  });
}
