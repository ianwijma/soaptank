// The wait for the photoreal look's first frame: with the switch on, the player never sees the
// normal look first. While the reef, the arena film, the bubble atlas and the guns of the first
// field load, the canvas stays hidden; when they are in (or have failed, or the time is up), the
// game is shown. Render side only: nothing here reads or changes the rules.

/** How long the first frame may wait for the photoreal pictures before the game is shown (ms). */
export const FIRST_FRAME_TIMEOUT_MS = 8000;

/** `wait`: something it needs is still loading; `ready`: all in; `failed`: it will not come. */
export type Readiness = 'wait' | 'ready' | 'failed';

/** What the first frame needs, as the handle knows it. */
export interface FirstFrameParts {
  /** False on a context without WebGL2: nothing is loaded there and the normal look stays. */
  loads: boolean;
  /** The reef and arena pictures: loaded, still loading, or failed. */
  pictures: 'loading' | 'loaded' | 'failed';
  /** The bubble atlas: both film routes draw from it (sprites, gun collars), so a failed one fails the look. */
  atlas: 'loading' | 'loaded' | 'failed';
  /** The reef and the arena film hold their pictures. */
  reefReady: boolean;
  filmReady: boolean;
  /** Guns of the first field whose model is not up on the GPU yet (loading or warming). */
  gunsPending: boolean;
}

export function firstFrameReadiness(parts: FirstFrameParts): Readiness {
  if (!parts.loads) return 'ready';
  if (parts.pictures === 'failed' || parts.atlas === 'failed') return 'failed';
  if (parts.pictures === 'loading' || !parts.reefReady || !parts.filmReady) return 'wait';
  if (parts.atlas === 'loading' || parts.gunsPending) return 'wait';
  return 'ready';
}

export interface FirstFrameWait {
  check: () => Readiness;
  /** One draw of the hidden scene per turn, so the guns go up on the GPU. */
  draw: () => void;
  /** Resolves at the next frame (or soon after, in a hidden tab). */
  nextFrame: () => Promise<void>;
  now: () => number;
  timeoutMs?: number;
  /** When the whole startup began (`now`'s clock), so the time spent loading modules counts. Default: now. */
  startedAt?: number;
  /** True once the renderer is gone: the wait ends at once. */
  cancelled?: () => boolean;
}

/**
 * Draws the hidden scene turn by turn until the photoreal look is ready. True when it is; false when
 * it failed, the time ran out or the renderer was destroyed (the normal look then shows).
 */
export async function waitForFirstFrame(wait: FirstFrameWait): Promise<boolean> {
  const started = wait.startedAt ?? wait.now(),
    limit = wait.timeoutMs ?? FIRST_FRAME_TIMEOUT_MS;
  for (;;) {
    if (wait.cancelled?.()) return false;
    // The time limit counts first: a poll that comes late and reports ready is too late.
    if (wait.now() - started >= limit) return false;
    const state = wait.check();
    if (state === 'ready') return true;
    if (state === 'failed') return false;
    wait.draw();
    await wait.nextFrame();
  }
}
