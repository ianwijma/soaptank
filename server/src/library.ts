import { and, count, desc, eq } from 'drizzle-orm';
import { OWN_NAME_MAX, OWN_TANKS_MAX } from '../../src/game/core/profile-validation';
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

interface Row {
  id: string;
  name: string;
  code: string;
  createdAt: number;
  keptMaker: string | null;
  keptBuild: string | null;
}

/** The row as the API gives it: the mark is there when both its parts are. */
function tankOf(row: Row): LibraryTank {
  const { keptMaker, keptBuild, ...tank } = row;
  return keptMaker !== null && keptBuild !== null
    ? { ...tank, kept: { maker: keptMaker, build: keptBuild } }
    : tank;
}

const COLUMNS = {
  id: libraryTanks.id,
  name: libraryTanks.name,
  code: libraryTanks.code,
  createdAt: libraryTanks.createdAt,
  keptMaker: libraryTanks.keptMaker,
  keptBuild: libraryTanks.keptBuild,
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
  input: { name: string; code: string; kept?: KeptMark },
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
 * not one of theirs (or not there). A kept mark that comes with it is stored; a request without
 * one leaves the mark as it is, so a device that does not know the mark never takes it away.
 */
export function replaceInLibrary(
  connection: Pick<Connection, 'db'>,
  userId: string,
  id: string,
  input: { name: string; code: string; kept?: KeptMark },
  now: number,
): LibraryTank | null {
  const [row] = connection.db
    .update(libraryTanks)
    .set({
      name: input.name,
      code: input.code,
      createdAt: now,
      ...(input.kept ? { keptMaker: input.kept.maker, keptBuild: input.kept.build } : {}),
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
