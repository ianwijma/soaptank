import { and, count, desc, eq } from 'drizzle-orm';
import {
  BUILTIN_TANK_IDS,
  OWN_NAME_MAX,
  OWN_TANKS_MAX,
} from '../../src/game/core/profile-validation';
import { BOSSES } from '../../src/game/data/catalog';
import { MAX_CODE_LENGTH, decodeBuildCode } from '../../src/game/core/tank-code-v2';
import { writeTransaction, type Connection } from './db';
import { newId } from './ids';
import { INVISIBLE } from './name-filter';
import { libraryTanks } from './schema';

/**
 * The account library (plan G, "Library"; decisions 14, 81, 82; the matrix row "Account library:
 * read and change own"): the private tanks of an account, each a name and a tank code. They are
 * the account's alone, are never published by being here, and follow the player to other devices.
 * A tank is added, listed, replaced (name and code, keeping its id) and deleted. `createdAt` is
 * the time it was added or last replaced.
 *
 * - **A tank code** is accepted when the game can read it (`decodeBuildCode`), the same reader the
 *   editor and the workshop use. A private tank is not held to the publishing rules (no role mark
 *   needed, no complexity check): it is the player's own draft, and the publish route checks it
 *   again when it is published.
 * - **The name** is plain text: control characters out, blanks folded, cut to the length a profile
 *   keeps (`OWN_NAME_MAX`). It is never shown to anybody else, so the name filter does not apply.
 * - **The most** an account holds is `LIBRARY_MAX`, the number a profile keeps (`OWN_TANKS_MAX`).
 *   UNCONFIRMED: the plan fixes no number.
 */
export const LIBRARY_MAX = OWN_TANKS_MAX;

/**
 * The mark of a tank kept from a removed workshop tank (decisions 208 and 210): the maker's name as
 * plain text, and the identity of the build it was kept with. The server only carries it, so it
 * follows the account to other devices; the game decides what it means.
 */
export interface KeptMark {
  maker: string;
  build: string;
}

export interface LibraryTank {
  id: string;
  name: string;
  code: string;
  createdAt: number;
  /** Absent for a tank that was not kept this way. */
  kept?: KeptMark;
  /** Absent for a tank that is no remix. */
  remixOf?: RemixMark;
}

/** A build identity as the game writes it: 128 bits in hex. */
const BUILD_IDENTITY = /^[0-9a-f]{32}$/;

/**
 * The kept mark of a request, checked: a maker's name cleaned as a tank name is, and a build
 * identity. Null for anything else. A mark of another shape is refused, not repaired; the maker's
 * name itself is cleaned and cut to the length of a tank name, as a tank's name is.
 */
export function cleanKeptMark(raw: unknown): KeptMark | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length !== 2 || !keys.includes('maker') || !keys.includes('build')) return null;
  const { maker, build } = raw as Record<string, unknown>;
  const name = cleanLibraryName(maker);
  if (name === null || typeof build !== 'string' || !BUILD_IDENTITY.test(build)) return null;
  return { maker: name, build };
}

/**
 * The remix mark (decisions 62 to 78): the direct parent a tank was remixed from. A built-in is
 * named by its id alone (its name comes from the game's catalog); a workshop tank by its id, the
 * exact version remixed and its name at that time (names never change, decision 109).
 */
export type RemixMark =
  { kind: 'builtin'; id: string } | { kind: 'workshop'; id: string; version: number; name: string };

const BOSS_IDS: ReadonlySet<string> = new Set(BOSSES.map((boss) => boss.id));

/** A workshop tank id, in the shape the routes read (`ids.ts`). */
const WORKSHOP_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The remix mark of a request, checked. Null for anything else: a mark of another shape (extra or
 * missing keys, a wrong type, a built-in id the game does not have, a version that is not a whole
 * number from 1) is refused, not repaired. The name of a workshop tank is cleaned and cut to the
 * length of a tank name, as a tank's name is.
 */
export function cleanRemixMark(raw: unknown): RemixMark | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const keys = Object.keys(raw);
  const { kind, id } = raw as Record<string, unknown>;
  if (typeof id !== 'string') return null;
  if (kind === 'builtin') {
    if (keys.length !== 2 || !keys.includes('kind') || !keys.includes('id')) return null;
    // A boss is no tank to remix (the picker offers none): its id is refused as a parent.
    return BUILTIN_TANK_IDS.has(id) && !BOSS_IDS.has(id) ? { kind, id } : null;
  }
  if (kind === 'workshop') {
    const { version, name } = raw as Record<string, unknown>;
    const exact = ['kind', 'id', 'version', 'name'];
    if (keys.length !== exact.length || !exact.every((key) => keys.includes(key))) return null;
    if (!WORKSHOP_ID.test(id)) return null;
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return null;
    const cleaned = cleanLibraryName(name);
    return cleaned === null ? null : { kind, id, version, name: cleaned };
  }
  return null;
}

interface Row {
  id: string;
  name: string;
  code: string;
  createdAt: number;
  keptMaker: string | null;
  keptBuild: string | null;
  remixKind: 'builtin' | 'workshop' | null;
  remixOf: string | null;
  remixVersion: number | null;
  remixName: string | null;
}

/** The stored parts of a mark as columns; all null for no mark. */
function remixColumns(mark: RemixMark | undefined) {
  return {
    remixKind: mark?.kind ?? null,
    remixOf: mark?.id ?? null,
    remixVersion: mark?.kind === 'workshop' ? mark.version : null,
    remixName: mark?.kind === 'workshop' ? mark.name : null,
  };
}

/** The row as the API gives it: each mark is there when all its parts are. */
function tankOf(row: Row): LibraryTank {
  const { keptMaker, keptBuild, remixKind, remixOf, remixVersion, remixName, ...tank } = row;
  const result: LibraryTank = { ...tank };
  if (keptMaker !== null && keptBuild !== null)
    result.kept = { maker: keptMaker, build: keptBuild };
  if (remixKind === 'builtin' && remixOf !== null)
    result.remixOf = { kind: 'builtin', id: remixOf };
  else if (
    remixKind === 'workshop' &&
    remixOf !== null &&
    remixVersion !== null &&
    remixName !== null
  )
    result.remixOf = { kind: 'workshop', id: remixOf, version: remixVersion, name: remixName };
  return result;
}

const COLUMNS = {
  id: libraryTanks.id,
  name: libraryTanks.name,
  code: libraryTanks.code,
  createdAt: libraryTanks.createdAt,
  keptMaker: libraryTanks.keptMaker,
  keptBuild: libraryTanks.keptBuild,
  remixKind: libraryTanks.remixKind,
  remixOf: libraryTanks.remixOf,
  remixVersion: libraryTanks.remixVersion,
  remixName: libraryTanks.remixName,
};

/** The name as it is kept, or null when nothing is left of it. */
export function cleanLibraryName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // Blanks become plain spaces first (a line break is a space, not nothing), then what shows as
  // nothing goes, then the spaces are folded, so no run of two is left behind.
  const folded = raw
    .normalize('NFC')
    .replace(/\s/gu, ' ')
    .replace(/[\p{C}]/gu, '')
    .replace(INVISIBLE, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  const name = [...folded].slice(0, OWN_NAME_MAX).join('').trim();
  return name === '' ? null : name;
}

/** `null` for a code the game can read, otherwise the message to give back. */
export function libraryCodeProblem(raw: unknown): string | null {
  if (typeof raw !== 'string') return 'A tank code must be text.';
  if (raw.length > MAX_CODE_LENGTH) return 'This tank code is too long.';
  try {
    decodeBuildCode(raw);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'This tank code cannot be read.';
  }
}

/** The account's tanks, the newest first. */
export function listLibrary(connection: Pick<Connection, 'db'>, userId: string): LibraryTank[] {
  return connection.db
    .select(COLUMNS)
    .from(libraryTanks)
    .where(eq(libraryTanks.userId, userId))
    .orderBy(desc(libraryTanks.createdAt), desc(libraryTanks.id))
    .all()
    .map(tankOf);
}

/** Adds a tank (already checked), or says the library is full. */
export function addToLibrary(
  connection: Pick<Connection, 'db'>,
  userId: string,
  input: { name: string; code: string; kept?: KeptMark; remixOf?: RemixMark },
  now: number,
): { ok: true; tank: LibraryTank } | { ok: false; error: 'library_full' } {
  return writeTransaction(connection, (tx) => {
    const held = tx
      .select({ n: count() })
      .from(libraryTanks)
      .where(eq(libraryTanks.userId, userId))
      .get()!.n;
    if (held >= LIBRARY_MAX) return { ok: false, error: 'library_full' } as const;
    const tank: LibraryTank = {
      id: newId(),
      name: input.name,
      code: input.code,
      createdAt: now,
      ...(input.kept ? { kept: input.kept } : {}),
      ...(input.remixOf ? { remixOf: input.remixOf } : {}),
    };
    tx.insert(libraryTanks)
      .values({
        id: tank.id,
        name: tank.name,
        code: tank.code,
        createdAt: tank.createdAt,
        userId,
        keptMaker: input.kept?.maker ?? null,
        keptBuild: input.kept?.build ?? null,
        ...remixColumns(input.remixOf),
      })
      .run();
    return { ok: true, tank } as const;
  });
}

/**
 * Replaces the name and the code of one of the account's own tanks (decision 168, the library sync:
 * a tank changed on a device is changed here, keeping its id so the other devices still know it).
 * `createdAt` becomes the time of the change, so it is "added or last changed" and the list stays
 * newest-first by it; the game's sync reads it as the time of the tank's last change. Null: it is
 * not one of theirs (or not there). A kept or remix mark that comes with it is stored; a request
 * without one leaves the mark as it is, so a device that does not know the mark never takes it away.
 */
export function replaceInLibrary(
  connection: Pick<Connection, 'db'>,
  userId: string,
  id: string,
  input: { name: string; code: string; kept?: KeptMark; remixOf?: RemixMark },
  now: number,
): LibraryTank | null {
  const [row] = connection.db
    .update(libraryTanks)
    .set({
      name: input.name,
      code: input.code,
      createdAt: now,
      ...(input.kept ? { keptMaker: input.kept.maker, keptBuild: input.kept.build } : {}),
      ...(input.remixOf ? remixColumns(input.remixOf) : {}),
    })
    .where(and(eq(libraryTanks.id, id), eq(libraryTanks.userId, userId)))
    .returning(COLUMNS)
    .all();
  return row ? tankOf(row) : null;
}

/** Deletes one of the account's own tanks. False: it is not one of theirs (or not there). */
export function removeFromLibrary(
  connection: Pick<Connection, 'db'>,
  userId: string,
  id: string,
): boolean {
  return (
    connection.db
      .delete(libraryTanks)
      .where(and(eq(libraryTanks.id, id), eq(libraryTanks.userId, userId)))
      .returning({ id: libraryTanks.id })
      .all().length > 0
  );
}
