import { Database } from 'bun:sqlite';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { Connection } from './db';
import { defaultMigrationsFolder } from './migrate';

/**
 * Backups of the one SQLite file (plan BE7; decision 12: the target is a folder in the homelab, and
 * the maintainer's own system copies it off the machine, so nothing here copies anywhere else).
 *
 * `backupDatabase` makes a consistent copy while the server runs: SQLite's `VACUUM INTO` reads one
 * snapshot of the data file and writes it as a new, compact database, and writers go on meanwhile
 * (the file is in WAL mode). A plain file copy of a running database can miss the write-ahead log
 * or catch it half written; this never does. The copy is written under a name that is not a backup,
 * checked (`integrity_check`, `foreign_key_check`, and that it is one of ours), made readable by its
 * owner alone, and only then renamed into place, so the backup folder never holds a half-made file.
 *
 * `restoreDatabase` puts a backup back as the data file. It is a command for a stopped server.
 *
 * Both are run as commands of the program (`bun index.js backup`, `bun index.js restore <file>`;
 * `runBackupCommand`, which the program's entry file calls before the data file is opened or
 * migrated).
 */

/** The name of a backup: `soaptank-<UTC time>.sqlite`. Only files of this shape are ever pruned. */
export const BACKUP_NAME = /^soaptank-\d{8}T\d{6}Z\.sqlite$/;

/** How many backups the folder keeps. UNCONFIRMED starting value; `SOAPTANK_BACKUP_KEEP` changes it. */
export const DEFAULT_BACKUP_KEEP = 14;

export const BACKUP_DIR_VARIABLE = 'SOAPTANK_BACKUP_DIR';
export const BACKUP_KEEP_VARIABLE = 'SOAPTANK_BACKUP_KEEP';

export const backupFileName = (now: number): string =>
  `soaptank-${new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')}.sqlite`;

export interface BackupResult {
  file: string;
  bytes: number;
  /** Older backups removed to keep the folder at the number it keeps. */
  pruned: string[];
}

/** The number of migrations a database file has run, or null if it is not one of ours. */
function migrationsRun(sqlite: Database): number | null {
  try {
    const row = sqlite.query('select count(*) as n from __drizzle_migrations').get() as {
      n: number;
    } | null;
    return row === null ? null : row.n;
  } catch {
    return null;
  }
}

/** The number of migrations this program knows (the journal next to it). */
function migrationsKnown(): number {
  const journal = JSON.parse(
    readFileSync(join(defaultMigrationsFolder(), 'meta', '_journal.json'), 'utf8'),
  ) as { entries: unknown[] };
  return journal.entries.length;
}

/**
 * Whether a closed file is a sound database of ours. Returns a sentence that says what is wrong,
 * or null. Opened read-only, so checking never changes it.
 */
export function problemWithDatabaseFile(path: string): string | null {
  let file: Database;
  try {
    file = new Database(path, { readonly: true, strict: true });
  } catch (error) {
    return `${path} cannot be opened as a SQLite database (${(error as Error).message}).`;
  }
  try {
    const integrity = file.query('pragma integrity_check').all() as { integrity_check: string }[];
    if (integrity.length !== 1 || integrity[0]!.integrity_check !== 'ok')
      return `${path} fails SQLite's integrity check.`;
    if (file.query('pragma foreign_key_check').all().length > 0)
      return `${path} holds rows that point to rows that are not there.`;
    if (migrationsRun(file) === null) return `${path} is not a Soap Tank database.`;
    return null;
  } catch (error) {
    return `${path} cannot be read as a database (${(error as Error).message}).`;
  } finally {
    file.close();
  }
}

/**
 * Writes a checked copy of the database into `folder` and keeps the newest `keep` backups there.
 * Safe while the server runs. A copy that fails its check is deleted and the call throws.
 */
export function backupDatabase(
  connection: Pick<Connection, 'sqlite'>,
  folder: string,
  now: number,
  keep: number = DEFAULT_BACKUP_KEEP,
): BackupResult {
  if (!Number.isSafeInteger(keep) || keep < 1)
    throw new Error('A folder keeps at least one backup.');
  mkdirSync(folder, { recursive: true });
  const final = join(folder, backupFileName(now));
  if (existsSync(final)) throw new Error(`${final} already exists; wait a second and run again.`);
  const partial = join(folder, `.${basename(final)}.partial`);
  rmSync(partial, { force: true });
  try {
    // One consistent snapshot, whatever the server writes meanwhile.
    connection.sqlite.run('VACUUM INTO ?', [partial]);
    const problem = problemWithDatabaseFile(partial);
    if (problem !== null) throw new Error(`The backup was not kept: ${problem}`);
    // The data holds Discord ids: readable by the owner of the folder only.
    chmodSync(partial, 0o600);
    renameSync(partial, final);
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }
  const names = readdirSync(folder)
    .filter((name) => BACKUP_NAME.test(name))
    .sort();
  const old = names
    .slice(0, Math.max(0, names.length - keep))
    .filter((name) => name !== basename(final));
  // The backup is made: a file that cannot be removed is said, not turned into a failed backup.
  const pruned: string[] = [];
  for (const name of old) {
    try {
      rmSync(join(folder, name));
      pruned.push(name);
    } catch (error) {
      console.error(`Could not remove the old backup ${name}: ${(error as Error).message}`);
    }
  }
  return { file: final, bytes: statSync(final).size, pruned };
}

export interface RestoreResult {
  restored: string;
  /** Where the data file that was replaced went, or null when there was none. */
  keptAside: string | null;
}

/**
 * Puts a backup in place as the data file at `databasePath`.
 *
 * - The backup is checked first and must not hold migrations this program does not know (it would
 *   be a backup of a newer version: start that version's image instead).
 * - The server must be stopped. A running or crashed server leaves the write-ahead log beside the
 *   file; with one there the restore is refused (a stopped server closes the file cleanly and
 *   removes it), because replacing the file under a log would corrupt the result.
 * - A data file that is there is moved aside (`<name>.before-restore-<time>`), never deleted.
 * - The copy is made next to the target and renamed into place, so the target is the old file or
 *   the whole new one.
 *
 * The restored file is brought up to date by the next start of the program, as any data file is.
 */
export function restoreDatabase(
  backupFile: string,
  databasePath: string,
  now: number,
): RestoreResult {
  if (databasePath === ':memory:')
    throw new Error('DATABASE_PATH is :memory:: nothing to restore.');
  if (!existsSync(backupFile)) throw new Error(`${backupFile} does not exist.`);
  const problem = problemWithDatabaseFile(backupFile);
  if (problem !== null) throw new Error(problem);
  const backup = new Database(backupFile, { readonly: true, strict: true });
  const run = migrationsRun(backup);
  backup.close();
  if (run! > migrationsKnown())
    throw new Error(
      `${backupFile} has more migrations (${run}) than this program knows (${migrationsKnown()}): restore it with the image that made it, or a newer one.`,
    );
  for (const side of ['-wal', '-shm'])
    if (existsSync(databasePath + side))
      throw new Error(
        `${databasePath}${side} exists: the server is running or did not stop cleanly. Stop it (a clean stop removes the file) and run the restore again.`,
      );
  mkdirSync(dirname(databasePath), { recursive: true });
  const partial = `${databasePath}.restoring`;
  rmSync(partial, { force: true });
  let keptAside: string | null = null;
  try {
    // A new, compact file made from the backup: a plain copy would carry the backup's own state.
    const source = new Database(backupFile, { readonly: true, strict: true });
    try {
      source.run('VACUUM INTO ?', [partial]);
    } finally {
      source.close();
    }
    const again = problemWithDatabaseFile(partial);
    if (again !== null) throw new Error(`The restored file was not used: ${again}`);
    chmodSync(partial, 0o600);
    if (existsSync(databasePath)) {
      const aside = `${databasePath}.before-restore-${backupFileName(now).slice('soaptank-'.length, -'.sqlite'.length)}`;
      // Never over an earlier file kept aside: that one is the data a restore replaced.
      if (existsSync(aside))
        throw new Error(`${aside} already exists; wait a second and run again.`);
      renameSync(databasePath, aside);
      keptAside = aside;
    }
    renameSync(partial, databasePath);
  } catch (error) {
    rmSync(partial, { force: true });
    // The old file was moved but the new one could not be put in its place: put the old one back.
    if (keptAside !== null && !existsSync(databasePath)) {
      try {
        renameSync(keptAside, databasePath);
      } catch {
        throw new Error(
          `${(error as Error).message} The old data file is at ${keptAside}; move it back by hand.`,
        );
      }
    }
    throw error;
  }
  return { restored: resolve(databasePath), keptAside };
}

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The commands `backup [folder]` and `restore <backup file>` of the program. They print one line
 * of JSON, as the jobs do, and return the exit code. The folder is the argument or
 * `SOAPTANK_BACKUP_DIR`; `SOAPTANK_BACKUP_KEEP` is how many backups to keep.
 */
export function runBackupCommand(
  command: 'backup' | 'restore',
  args: string[],
  env: Env,
  databasePath: string,
  now: number,
  openConnection: () => Connection,
): number {
  try {
    if (command === 'restore') {
      const [file, ...extra] = args;
      if (file === undefined || extra.length > 0)
        throw new Error('Usage: restore <backup file> (stop the server first).');
      console.log(JSON.stringify(restoreDatabase(file, databasePath, now)));
      return 0;
    }
    const folder = args[0] ?? env[BACKUP_DIR_VARIABLE]?.trim();
    if (!folder || args.length > 1)
      throw new Error(`Usage: backup [folder]. Without a folder, ${BACKUP_DIR_VARIABLE} is used.`);
    const rawKeep = env[BACKUP_KEEP_VARIABLE]?.trim();
    // An empty variable is the same as not set, as in the configuration.
    const keep = rawKeep ? Number(rawKeep) : DEFAULT_BACKUP_KEEP;
    if (!/^\d+$/.test(rawKeep || '1') || !Number.isSafeInteger(keep) || keep < 1)
      throw new Error(`${BACKUP_KEEP_VARIABLE} must be a whole number of 1 or more.`);
    if (databasePath === ':memory:' || !existsSync(databasePath))
      throw new Error(`There is no data file at ${databasePath} to back up.`);
    const connection = openConnection();
    try {
      console.log(JSON.stringify(backupDatabase(connection, folder, now, keep)));
    } finally {
      connection.close();
    }
    return 0;
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
}
