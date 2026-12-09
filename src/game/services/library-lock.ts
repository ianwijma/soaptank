/**
 * The one lock of the account sync on this device (decisions 168, 185, 199). A pass of the library
 * and subscription sync holds it from its first call to its last, so what else changes the
 * library through the same links (a removed subscription that becomes an own tank, decision 199)
 * waits for the pass instead of running in the middle of it: the pass would not see the tank it
 * made, and the next pass would send the same tank twice. Across the tabs of one browser; the
 * devices of one account are told apart by what the pass finds in the account (the same name and
 * code are linked, not copied).
 */
export const LIBRARY_LOCK = 'soaptank-library-sync';

/** Runs `work` alone, as the sync's own passes do; with no locks in this browser, at once. */
export async function withLibraryLock<T>(work: () => Promise<T> | T): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? locks.request(LIBRARY_LOCK, async () => work()) : work();
}
