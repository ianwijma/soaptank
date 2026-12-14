import type { FxEndCause, Projectile } from '../core/types';

/**
 * Ends a shot for the sweep at the end of the field frame, and says why. The cause is render-only
 * (decision 167): it picks how a heavy shot's burst looks and is never read by a rule. Every site
 * that kills a shot goes through here, so no ending is left without a cause.
 */
export function killShot(b: Projectile, cause: FxEndCause): void {
  b.endCause = cause;
  b.dead = true;
}

/**
 * Queues a shot for removal after the frame without marking it dead (it keeps acting this frame),
 * and says why.
 */
export function endShotAfterFrame(b: Projectile, cause: FxEndCause): void {
  b.endCause = cause;
  b.removeAfterFrame = true;
}
