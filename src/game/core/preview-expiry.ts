/**
 * Preview builds keep their saves (run saves and profile) for 7 days after the last write (spec
 * `docs/preview-dev-tools-spec.md`, decision 4). This is the decision alone; the browser service
 * that reads the stamp and clears the storage is `services/preview-expiry.ts`. Wall-clock time is
 * fine here: nothing in the simulation reads it.
 */
export const PREVIEW_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Whether preview saves written last at `lastWrite` (ms since the epoch) have expired at `now`.
 * No stamp, or one that is not a time, means nothing to expire. A stamp in the future (a clock
 * that moved back) does not expire anything.
 */
export function previewExpired(now: number, lastWrite: number | null | undefined): boolean {
  if (typeof lastWrite !== 'number' || !Number.isFinite(lastWrite)) return false;
  if (!Number.isFinite(now)) return false;
  return now - lastWrite > PREVIEW_TTL_MS;
}
