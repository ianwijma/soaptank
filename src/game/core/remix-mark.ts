/**
 * The remix mark of a tank (decisions 69 to 85): which tank it was remixed from. Pure helpers for
 * the guard, the stripping of a bad mark on load, the draft of a built-in remix and the marks the
 * Workshop copies take. The shape is the server's `RemixMark` (`server/src/library.ts`).
 */
import { AVATARS, BOSSES, ENEMIES } from '../data/catalog';
import type { RemixMark, TankDesign } from './types';

/** The longest Workshop name a mark keeps (a tank's stored name length). */
const MARK_NAME_MAX = 100;
/** A Workshop tank id, in the shape the server reads (`server/src/ids.ts`). */
const WORKSHOP_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** The ending of a remix's name. */
const REMIX_SUFFIX = ' Remix';
/**
 * The editor's name limit: a copy of `EDITOR_NAME_MAX` (`simulation/editor-save.ts`), which this
 * module cannot import because the shapes compile without the simulation. A test holds them equal.
 */
const NAME_MAX = 25;

const BUILTIN_IDS: ReadonlySet<string> = new Set(
  [...AVATARS, ...ENEMIES, ...BOSSES].map((tank) => tank.id),
);

/** Whether a value is a remix mark of exactly the stored shape (exact keys, real built-in id). */
export function isRemixMark(value: unknown): value is RemixMark {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const { kind, id } = value as Record<string, unknown>;
  if (typeof id !== 'string') return false;
  if (kind === 'builtin') return keys.length === 2 && BUILTIN_IDS.has(id);
  if (kind === 'workshop') {
    const { version, name } = value as Record<string, unknown>;
    return (
      keys.length === 4 &&
      WORKSHOP_ID.test(id) &&
      typeof version === 'number' &&
      Number.isSafeInteger(version) &&
      version >= 1 &&
      typeof name === 'string' &&
      name !== '' &&
      [...name].length <= MARK_NAME_MAX
    );
  }
  return false;
}

/**
 * The design without a bad `remixOf`: a bad mark is dropped, the tank never is. A design with a
 * good mark, or none, is returned as it came. Anything that is not an object is returned as is
 * (the design check refuses it afterwards).
 */
export function stripBadRemixMark<T>(design: T): T {
  if (typeof design !== 'object' || design === null || !('remixOf' in design)) return design;
  if (isRemixMark(design.remixOf)) return design;
  const { remixOf: _bad, ...rest } = design as Record<string, unknown>;
  return rest as T;
}

/** The design without its remix mark: what a tank export (file or code) holds (decision 82). */
export function withoutRemixMark(design: TankDesign): TankDesign {
  if (design.remixOf === undefined) return design;
  const { remixOf: _mark, ...rest } = design;
  return rest;
}

/**
 * The unsaved draft of a remix of a built-in (decisions 70, 73, 85): a copy of the built-in with
 * the id `new`, no source code, the name "<Name> Remix" (cut to the editor's name limit, the
 * ending kept), the mark, and its class, avatar flag and parts as they are. Its author is the
 * player (the profile slot's name, as a new enemy tank's is, decision 157); with no name to give,
 * the built-in's own author stays.
 */
export function builtInRemixDraft(design: TankDesign, playerName?: string): TankDesign {
  const base = [...design.name]
    .slice(0, NAME_MAX - REMIX_SUFFIX.length)
    .join('')
    .trim();
  // A design is plain JSON; `structuredClone` is not in the DOM-free library the shapes compile with.
  const {
    sourceCode: _code,
    keptFrom: _kept,
    ...rest
  } = JSON.parse(JSON.stringify(design)) as TankDesign;
  return {
    ...rest,
    id: 'new',
    name: `${base}${REMIX_SUFFIX}`,
    author: playerName?.trim() || design.author,
    remixOf: { kind: 'builtin', id: design.id },
  };
}

/** The mark of a copy of the exact Workshop version `version` of tank `id`, named `name`. */
export function workshopRemixMark(id: string, version: number, name: string): RemixMark {
  return { kind: 'workshop', id, version, name };
}

/** The draft key of a built-in remix (`remix:<built-in id>`), or null for any other tank. */
export function remixDraftKey(tank: TankDesign): string | null {
  return tank.id === 'new' && tank.remixOf?.kind === 'builtin' ? `remix:${tank.remixOf.id}` : null;
}

/** The text after "Remix of": the catalog name of a built-in, the stored name of a Workshop tank. */
export function remixLabel(mark: RemixMark): string {
  if (mark.kind === 'workshop') return mark.name;
  const found = [...AVATARS, ...ENEMIES, ...BOSSES].find((tank) => tank.id === mark.id);
  return found?.name ?? mark.id;
}
