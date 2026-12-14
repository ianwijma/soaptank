/**
 * Reduced motion (decision 150): the device's `prefers-reduced-motion` unless the player chose
 * (`Settings.reducedMotion` null = follow the device). It lives in the render layer because the
 * renderer reads it; the shell reads it from here too.
 */
import type { Settings } from '../core/types';

const QUERY = '(prefers-reduced-motion: reduce)';

function query(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(QUERY);
}

/** Does the device ask for reduced motion? False without a window or `matchMedia`. */
export function deviceReducedMotion(): boolean {
  return query()?.matches ?? false;
}

/** Calls `cb` with the new device value whenever it changes. Returns the unsubscribe. */
export function onDeviceReducedMotionChange(cb: (reduced: boolean) => void): () => void {
  const mq = query();
  if (!mq) return () => {};
  const listener = (event: MediaQueryListEvent) => cb(event.matches);
  mq.addEventListener('change', listener);
  return () => mq.removeEventListener('change', listener);
}

/** The effective reduced motion: the player's choice, else the device's. */
export function reducedMotionOn(
  settings: Pick<Settings, 'reducedMotion'>,
  device: boolean,
): boolean {
  return settings.reducedMotion ?? device;
}
