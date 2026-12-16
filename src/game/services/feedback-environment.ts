/**
 * The browser's part of a feedback report's `app` and `input` groups (docs/feedback-plan.md,
 * section 5): the network state, the service worker, the storage estimate and the connected
 * gamepad. Numbers and flags only for the blob. For the diagnostics file (decision 175) it also
 * reads the storage key names with the size of each value, the cache and IndexedDB names, and
 * keeps the last library sync passes; no storage value is ever kept.
 */
import type { FeedbackApp, FeedbackInput } from '../core/feedback-details';
import { FEEDBACK_LOOKUP_TIMEOUT_MS } from '../core/feedback-form';
import { TIMED_OUT, within } from './feedback-bound';

/** The state that is known at once: online or not, and whether a service worker controls the page. */
export function browserApp(): { online: boolean; serviceWorker: { controlled: boolean } } {
  return {
    online: navigator.onLine,
    serviceWorker: { controlled: !!navigator.serviceWorker?.controller },
  };
}

/**
 * The storage estimate, which the browser answers later; undefined where it cannot say, and
 * `timed-out` when it has not answered within the bound (the report goes without it).
 */
export async function browserStorage(
  ms = FEEDBACK_LOOKUP_TIMEOUT_MS,
): Promise<FeedbackApp['storage'] | 'timed-out'> {
  const storage = navigator.storage;
  if (!storage) return undefined;
  const asked = await within(
    Promise.all([
      storage.estimate?.().catch(() => undefined),
      storage.persisted?.().catch(() => undefined),
    ]),
    ms,
  );
  if (asked === TIMED_OUT) return 'timed-out';
  const [estimate, persisted] = asked;
  return {
    usageBytes: estimate?.usage,
    quotaBytes: estimate?.quota,
    persisted,
  };
}

/**
 * The key names of a web storage with the byte size of each value (UTF-16, two bytes a unit).
 * The value is measured and dropped at once; it is never kept or sent. Empty where the storage
 * cannot be read.
 */
function storageKeys(storage: Storage | undefined): Array<{ key: string; bytes: number }> {
  const out: Array<{ key: string; bytes: number }> = [];
  try {
    if (!storage) return out;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null)
        out.push({ key, bytes: ((storage.getItem(key) ?? '').length + key.length) * 2 });
    }
  } catch {}
  return out;
}

/** The local and session storage key names with sizes (the builder filters the names). */
export function browserStorageKeys(): {
  local: ReturnType<typeof storageKeys>;
  session: ReturnType<typeof storageKeys>;
} {
  const read = (name: 'localStorage' | 'sessionStorage') => {
    try {
      return window[name];
    } catch {
      return undefined;
    }
  };
  return { local: storageKeys(read('localStorage')), session: storageKeys(read('sessionStorage')) };
}

/**
 * The cache names and IndexedDB database names (the builder names only the game's own and counts
 * the rest); each list is empty where the browser will not say, or has not said within the bound
 * (`timedOut`: the part is left out, never waited for).
 */
export async function browserStorageNames(ms = FEEDBACK_LOOKUP_TIMEOUT_MS): Promise<{
  caches: string[];
  indexedDb: string[];
  timedOut: boolean;
}> {
  let timedOut = false;
  const lookup = async (ask: () => Promise<string[]> | undefined) => {
    try {
      const asked = ask();
      if (!asked) return [];
      const names = await within(asked, ms);
      if (names === TIMED_OUT) {
        timedOut = true;
        return [];
      }
      return names;
    } catch {
      return [];
    }
  };
  const [caches, indexedDb] = await Promise.all([
    lookup(() => globalThis.caches?.keys?.()),
    lookup(() =>
      globalThis.indexedDB
        ?.databases?.()
        .then((list) => list.flatMap((entry) => (entry.name ? [entry.name] : []))),
    ),
  ]);
  return { caches, indexedDb, timedOut };
}

/** The last library sync passes of this page (status and counts, no account), oldest first. */
const syncPasses: Array<{ at: number; status: string; counts?: Record<string, number> }> = [];
const SYNC_PASSES_KEPT = 10;
export function recordSyncPass(status: string, counts?: Record<string, number>) {
  syncPasses.push({
    at: Math.round(typeof performance === 'undefined' ? 0 : performance.now()),
    status,
    ...(counts && { counts: { ...counts } }),
  });
  if (syncPasses.length > SYNC_PASSES_KEPT) syncPasses.shift();
}
export const syncHistory = () => syncPasses.map((pass) => ({ ...pass }));

/** The connected gamepad's name, when one is connected (the page reads no other device). */
export function browserInput(): FeedbackInput {
  const pads = navigator.getGamepads?.() ?? [];
  const pad = [...pads].find((held) => held?.connected);
  return pad ? { gamepadName: pad.id } : {};
}
