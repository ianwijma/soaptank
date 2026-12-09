/**
 * The one-time note when held subscriptions became the player's own tanks (decision 209). Every
 * path that makes such a tank queues the names here (`keepAndTell` in `workshop-removed.ts`), so no
 * path can skip the note; the game shows what is queued (`onKeptNote`).
 *
 * Names queued in the same pass are one note (several tanks at once are counted, `keptNotice`): the
 * subscription sync holds the queue for the length of its pass (`holdKeptNotes`), everything else is
 * delivered at the next microtask. With no listener (the game is not up yet) the names wait.
 */

type Listener = (names: string[]) => void;

let queued: string[] = [];
let holds = 0;
let scheduled = false;
const listeners = new Set<Listener>();

function schedule() {
  if (scheduled || holds > 0 || queued.length === 0 || listeners.size === 0) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    // A hold or a listener that left meanwhile: wait for the next trigger.
    if (holds > 0 || queued.length === 0 || listeners.size === 0) return;
    const names = queued;
    queued = [];
    for (const listener of [...listeners]) listener(names);
  });
}

/** Names of tanks made from removed subscriptions on this device, now. */
export function queueKeptNote(names: readonly string[]) {
  if (names.length === 0) return;
  queued = [...queued, ...names];
  schedule();
}

/** Holds delivery until the returned function is called (one pass of the sync is one note). */
export function holdKeptNotes(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    schedule();
  };
}

/** The game's listener; what was queued before it came is delivered to it. Returns the way off. */
export function onKeptNote(listener: Listener): () => void {
  listeners.add(listener);
  schedule();
  return () => {
    listeners.delete(listener);
  };
}

/** For tests: nothing queued, nothing held, no listener. */
export function resetKeptNotes() {
  queued = [];
  holds = 0;
  scheduled = false;
  listeners.clear();
}
