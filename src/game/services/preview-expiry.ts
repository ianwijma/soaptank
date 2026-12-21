import { PREVIEW_TTL_MS, previewExpired } from '../core/preview-expiry';
import { PREVIEW_STAMP_KEY, isPreviewBuild } from './preview-stamp';
import { SLOT_COUNT } from './profile-slots';
import { runStore, type RunStore } from './run-store';
import { USE_REPORT_KEY } from './use-reports';

type Storage_ = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export interface ExpireOptions {
  preview?: boolean;
  storage?: Storage_ | null;
  runs?: Pick<RunStore, 'expire'>;
  now?: number;
}

const PROFILE_PREFIX = 'soaptank.profile.v1';

/**
 * Preview builds only: when the last write is older than 7 days, clears the run saves, the profile
 * slots and the use-report queue, then restarts the clock. Call it before anything reads a save.
 * The run store takes calls in order, so a read after this sees the cleared saves. Returns whether
 * it cleared. Never throws; production: does nothing.
 */
export function expirePreviewStorage(options: ExpireOptions = {}): boolean {
  const preview = options.preview ?? isPreviewBuild();
  if (!preview) return false;
  const now = options.now ?? Date.now();
  try {
    const storage = options.storage === undefined ? globalThis.localStorage : options.storage;
    if (!storage) return false;
    const text = storage.getItem(PREVIEW_STAMP_KEY);
    const last = text === null ? null : Number(text);
    if (!previewExpired(now, last)) {
      // First visit with no stamp: the clock starts now.
      if (text === null) storage.setItem(PREVIEW_STAMP_KEY, String(now));
      return false;
    }
    const doomed: string[] = [USE_REPORT_KEY];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null && key.startsWith(PROFILE_PREFIX)) doomed.push(key);
    }
    for (const key of doomed) storage.removeItem(key);
    const runs = options.runs ?? runStore;
    // Only saves written before the cutoff go: another tab may be committing a fresh one.
    const cutoff = now - PREVIEW_TTL_MS;
    for (let slot = 1; slot <= SLOT_COUNT; slot++) void runs.expire(slot, cutoff);
    storage.setItem(PREVIEW_STAMP_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}
