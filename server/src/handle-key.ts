import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { writeTransaction, type Connection, type Db } from './db';
import { users } from './schema';

/**
 * Handle uniqueness "whatever the case" (decision 121), also for letters outside ASCII. SQLite's
 * `NOCASE` folds the case of the 26 ASCII letters only, so "Éric" and "éric" would be two rows. Each
 * account with a handle therefore also holds its `handle_key`: the handle folded by `foldHandle`,
 * under a unique index. The handle is shown as the person wrote it; the key only decides who is
 * "the same". A key is set by every code path that sets a handle and emptied where it is emptied.
 *
 * UNCONFIRMED: what "the same" means. Handles are already in NFKC (`text-rules.ts`), and the fold
 * is the full Unicode upper-then-lower case mapping ("Straße" and "STRASSE" are one handle, the
 * final and the capital sigma are one). Look-alike letters of other scripts are not folded (the
 * script rule of `text-rules.ts` covers Latin mixed with Cyrillic or Greek; a full confusables
 * check is not built).
 */
export function foldHandle(handle: string): string {
  return handle.normalize('NFKC').toUpperCase().toLowerCase();
}

/**
 * The account that holds this handle or one that is the same once folded, if any. Looks at the key
 * and, for a row that has none, at the handle itself (`NOCASE`, as the first unique index).
 */
export function holderOfHandle(db: Pick<Db, 'select'>, handle: string): { id: string } | undefined {
  return db
    .select({ id: users.id })
    .from(users)
    .where(or(eq(users.handleKey, foldHandle(handle)), eq(users.handle, handle)))
    .get();
}

/**
 * Gives a key to every account that has a handle and no key: the accounts of a database made before
 * the key existed. Run after the migrations, at every start (it does nothing when every handle has
 * its key). It first checks that no two handles are one once folded: if two are, it changes
 * nothing and stops the start with a message that names both accounts, because deciding whose
 * name is kept is not the program's to do. Rename one of them by hand
 * (`update users set handle = '<other name>', handle_key = null where id = '<id>'`: the key is
 * cleared so it is made again from the new name) and start again.
 */
export function backfillHandleKeys(connection: Pick<Connection, 'db'>): number {
  return writeTransaction(connection, (tx) => {
    // A database brought only part of the way (a test that stops at an older migration) has no key.
    const columns = tx.all<{ name: string }>(sql`select name from pragma_table_info('users')`);
    if (!columns.some((c) => c.name === 'handle_key')) return 0;
    const unkeyed = tx
      .select({ id: users.id, handle: users.handle })
      .from(users)
      .where(and(isNotNull(users.handle), isNull(users.handleKey)))
      .all();
    if (unkeyed.length === 0) return 0;
    const holders = new Map<string, { id: string; handle: string }>();
    for (const row of tx
      .select({ id: users.id, handle: users.handle, key: users.handleKey })
      .from(users)
      .where(isNotNull(users.handleKey))
      .all())
      holders.set(row.key!, { id: row.id, handle: row.handle! });
    const keys: { id: string; key: string }[] = [];
    for (const row of unkeyed) {
      const key = foldHandle(row.handle!);
      const other = holders.get(key);
      if (other)
        throw new Error(
          `Two accounts hold handles that are the same once the case is folded: "${other.handle}" (account ${other.id}) and "${row.handle}" (account ${row.id}). Give one of them another handle by hand ("update users set handle = '<other name>', handle_key = null where id = '<account>'"; the key is cleared so it is made again from the new name) and start again.`,
        );
      holders.set(key, { id: row.id, handle: row.handle! });
      keys.push({ id: row.id, key });
    }
    for (const { id, key } of keys)
      tx.update(users).set({ handleKey: key }).where(eq(users.id, id)).run();
    return keys.length;
  });
}
