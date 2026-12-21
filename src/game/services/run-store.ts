/**
 * Run saves in IndexedDB, one per profile slot (plan, workstream C). A checkpoint is any plain
 * JSON value; the store does not look inside it. Each slot keeps the current checkpoint and the one
 * before it as a backup.
 *
 * Nothing here throws or rejects: IndexedDB missing, blocked, slow to open or full gives `false`
 * or `{ status: 'failed' }`, so a caller in the game loop needs no handling to stay alive. After a
 * failed open the next call tries again. Calls take effect in the order they were made, so a
 * `remove` after an unfinished `write` leaves nothing.
 */
import { stampPreviewWrite } from './preview-stamp';

const DATABASE = 'soaptank.runs';
const STORE = 'runs';
const currentKey = (slot: number) => `${slot}.current`;
const backupKey = (slot: number) => `${slot}.backup`;
/** When the slot was last written (ms since the epoch), kept in the same transaction as the save. */
const writtenKey = (slot: number) => `${slot}.written`;

export type RunRead =
  /** `source` is `backup` when the current checkpoint is missing or unreadable. */
  | { status: 'ok'; checkpoint: unknown; source: 'current' | 'backup' }
  /** The storage answered and holds nothing for the slot. */
  | { status: 'none' }
  /** The storage holds something for the slot, but no checkpoint that can be read. */
  | { status: 'unreadable' }
  /** The storage could not be read, so nothing is known. */
  | { status: 'failed' };

export interface RunStore {
  /**
   * Stores a checkpoint and moves the current one to backup, both or neither. The value is copied
   * when the call is made, so the caller may go on changing it. False: nothing was changed.
   */
  write(slot: number, checkpoint: unknown): Promise<boolean>;
  /** `from: 'backup'` passes over the current checkpoint, for one that reads but cannot be used. */
  read(slot: number, from?: 'backup'): Promise<RunRead>;
  /** Removes the current checkpoint and the backup. False: nothing was changed. */
  remove(slot: number): Promise<boolean>;
  /**
   * Preview expiry: removes the slot's saves, but only when the record itself was written at or
   * before `cutoff` (ms since the epoch) or has no write time. The check and the delete share one
   * transaction, so a save committed after the decision to expire survives.
   */
  expire(slot: number, cutoff: number): Promise<boolean>;
}

/** The checkpoint in a stored record, or null when there is none or it cannot be read. */
function parse(record: unknown): { checkpoint: unknown } | null {
  if (typeof record !== 'string') return null;
  try {
    return { checkpoint: JSON.parse(record) };
  } catch {
    return null;
  }
}

/** Reads one record; a request that fails is noted and does not abort the transaction. */
function getRecord(store: IDBObjectStore, key: string) {
  const request = store.get(key);
  const found = { failed: false, value: undefined as unknown };
  request.onsuccess = () => (found.value = request.result);
  request.onerror = (event) => {
    event.preventDefault();
    found.failed = true;
  };
  return found;
}

/** How long an open may take before the calls waiting for it report failure. */
const OPEN_TIMEOUT_MS = 5000;

/** Tests pass their own factory and timeout; the game uses the browser's. */
export function createRunStore(
  factory: () => IDBFactory | undefined = () => globalThis.indexedDB,
  openTimeout = OPEN_TIMEOUT_MS,
): RunStore {
  let connection: Promise<IDBDatabase> | null = null;
  const forget = () => (connection = null);

  function open(): Promise<IDBDatabase> {
    // A factory that is missing or throws rejects the promise, like a failed open.
    return new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory()!.open(DATABASE, 1);
      // A blocked or stuck open may still succeed later; nobody is waiting for it by then.
      let givenUp = false;
      const giveUp = (reason: unknown) => {
        givenUp = true;
        clearTimeout(timer);
        reject(reason);
      };
      const timer = setTimeout(() => giveUp(new Error('IndexedDB did not open.')), openTimeout);
      request.onblocked = () => giveUp(new Error('IndexedDB is blocked.'));
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onerror = () => giveUp(request.error);
      request.onsuccess = () => {
        const database = request.result;
        if (givenUp) return database.close();
        clearTimeout(timer);
        // The browser closed it, or a newer version of the game wants it: open again next time.
        database.onclose = forget;
        database.onversionchange = () => {
          database.close();
          forget();
        };
        resolve(database);
      };
    });
  }

  /** Runs `body` in one transaction and gives its result once the transaction has committed. */
  async function transact<T>(
    mode: IDBTransactionMode,
    body: (store: IDBObjectStore) => () => T,
  ): Promise<T> {
    connection ??= open();
    const opening = connection;
    let database: IDBDatabase;
    try {
      database = await opening;
    } catch (error) {
      if (connection === opening) forget();
      throw error;
    }
    return new Promise<T>((resolve, reject) => {
      let transaction: IDBTransaction;
      try {
        transaction = database.transaction(STORE, mode);
      } catch (error) {
        // A connection that no longer takes transactions is dropped.
        if (connection === opening) forget();
        throw error;
      }
      let result: () => T;
      transaction.oncomplete = () => resolve(result());
      transaction.onabort = () => reject(transaction.error);
      try {
        result = body(transaction.objectStore(STORE));
      } catch (error) {
        // Without this the requests already made would still be committed.
        transaction.abort();
        throw error;
      }
    });
  }

  const succeeded = (done: Promise<unknown>) =>
    done.then(
      () => true,
      () => false,
    );

  return {
    async write(slot, checkpoint) {
      let text: string | undefined;
      try {
        // Before the first `await`: the value as it is now.
        text = JSON.stringify(checkpoint);
      } catch {
        return false;
      }
      if (text === undefined) return false;
      const written = await succeeded(
        transact('readwrite', (store) => {
          const request = store.get(currentKey(slot));
          const rotate = (previous: unknown) => {
            try {
              // An unreadable current record must not replace a good backup.
              if (parse(previous)) store.put(previous, backupKey(slot));
              store.put(text, currentKey(slot));
              store.put(Date.now(), writtenKey(slot));
            } catch {
              // Thrown inside an event handler it would reach the page as an uncaught error.
              store.transaction.abort();
            }
          };
          request.onsuccess = () => rotate(request.result);
          request.onerror = (event) => {
            event.preventDefault();
            rotate(undefined);
          };
          return () => undefined;
        }),
      );
      if (written) stampPreviewWrite();
      return written;
    },

    async read(slot, from) {
      try {
        return await transact<RunRead>('readonly', (store) => {
          const current = getRecord(store, currentKey(slot));
          const backup = getRecord(store, backupKey(slot));
          return () => {
            const fromCurrent = from === 'backup' ? null : parse(current.value);
            if (fromCurrent) return { status: 'ok', ...fromCurrent, source: 'current' };
            const fromBackup = parse(backup.value);
            if (fromBackup) return { status: 'ok', ...fromBackup, source: 'backup' };
            if (current.failed || backup.failed) return { status: 'failed' };
            const asked = from === 'backup' ? [backup] : [current, backup];
            return {
              status: asked.some(({ value }) => value !== undefined) ? 'unreadable' : 'none',
            };
          };
        });
      } catch {
        return { status: 'failed' };
      }
    },

    remove(slot) {
      return succeeded(
        transact('readwrite', (store) => {
          store.delete(currentKey(slot));
          store.delete(backupKey(slot));
          store.delete(writtenKey(slot));
          return () => undefined;
        }),
      );
    },

    expire(slot, cutoff) {
      return succeeded(
        transact('readwrite', (store) => {
          const request = store.get(writtenKey(slot));
          const decide = (written: unknown) => {
            try {
              // A save written after the cutoff is newer than the expiry decision: keep it.
              if (typeof written === 'number' && written > cutoff) return;
              store.delete(currentKey(slot));
              store.delete(backupKey(slot));
              store.delete(writtenKey(slot));
            } catch {
              store.transaction.abort();
            }
          };
          request.onsuccess = () => decide(request.result);
          request.onerror = (event) => {
            event.preventDefault();
            store.transaction.abort();
          };
          return () => undefined;
        }),
      );
    },
  };
}

/** The run saves of this browser. */
export const runStore = createRunStore();
