// The app frame's addresses (docs/v2-plan.md, section 4, "One app frame"): which address each
// screen of the frame has, and what the browser's Back and Forward may do. Pure data, no browser.

import { isWorkshopId } from './workshop-api';
import { parseWorkshopReference, type WorkshopReference } from './workshop-reference';

/** The screens the frame switches between. The menu and a run share one address. */
export type FrameScreen = 'menu' | 'game' | 'creator' | 'library' | 'arena' | 'workshop';
export type FrameAddress = '/' | '/editor' | '/library' | '/arena' | '/workshop';

/** What Back or Forward does when the address changes under the frame. */
export type PopAction =
  | 'none' // the address already belongs to the screen shown
  | 'open-menu' // from My tanks or the arena to the menu
  | 'open-library' // to My tanks
  | 'open-editor' // to a new tank in the editor
  | 'open-arena' // to the test arena
  | 'open-workshop' // to the workshop, or to another place in it (its tail is the address's)
  | 'request-exit' // the editor's own "Exit tank creator" request (its save/discard dialog)
  | 'refuse'; // the screen cannot be entered from here: keep what is shown

const ADDRESS: Record<FrameScreen, FrameAddress> = {
  menu: '/',
  game: '/',
  creator: '/editor',
  library: '/library',
  arena: '/arena',
  workshop: '/workshop',
};

/** What shows an address's area from outside it; the menu's own address is `open-menu`. */
const OPEN: Record<
  Exclude<FrameAddress, '/'>,
  'open-editor' | 'open-library' | 'open-arena' | 'open-workshop'
> = {
  '/editor': 'open-editor',
  '/library': 'open-library',
  '/arena': 'open-arena',
  '/workshop': 'open-workshop',
};

export function addressOf(screen: FrameScreen): FrameAddress {
  return ADDRESS[screen];
}

/**
 * The frame address a path belongs to, or null for a path the frame has no area for.
 * Only the path counts: a query or hash on the address never changes the area. Everything under
 * `/workshop` is the workshop's area (the place in it is the address's tail, `workshop-address.ts`).
 */
export function parseAddress(pathname: string): FrameAddress | null {
  const bare = pathname.split(/[?#]/, 1)[0];
  const path = bare.length > 1 ? bare.replace(/\/+$/, '') : bare;
  if (path === '/workshop' || path.startsWith('/workshop/')) return '/workshop';
  return path === '/' || Object.hasOwn(OPEN, path) ? (path as FrameAddress) : null;
}

/**
 * The tank an editor or arena address names (`?tank=local:<id>`, docs/v2-plan.md, section 4): the
 * id of a tank kept in the player's library, or null when the address names none. Anything after
 * `local:` is taken as the id, so a link with a wrong id finds nothing and says so. The other
 * spellings (`?tank=<id>`, with `version`) belong to the workshop and name no local tank.
 */
export function parseLocalTank(search: string): string | null {
  const value = new URLSearchParams(search).get('tank');
  if (!value?.startsWith('local:') || value.length <= 'local:'.length) return null;
  const id = value.slice('local:'.length);
  // The address can carry a NUL (`%00`), which starts a workshop tank's key, and a `%01`, which
  // marks the opponent in an arena key (`arenaKey`): no library tank's key holds either.
  return id.startsWith('\u0000') || id.includes('\u0001') ? null : id;
}

/**
 * The tank an address names is carried as one string, its "key", which the history compares and
 * writes back: a library tank's key is its bare id (`?tank=local:<id>`); a workshop tank's key
 * (`?tank=<id>` or `?tank=<id>&version=<n>`, decision 3) starts with a character no address can
 * carry, so no library id can be taken for one.
 */
const WORKSHOP_KEY = '\u0000workshop:';

/** The key of a workshop tank, at a version or (none) the one the player has or the latest. */
export function workshopTankKey(ref: WorkshopReference): string {
  return `${WORKSHOP_KEY}${ref.id}${ref.version === undefined ? '' : `@${ref.version}`}`;
}
/** The workshop tank a key names, or null for a library tank's key or none. */
export function workshopReferenceOfKey(key: string | null | undefined): WorkshopReference | null {
  if (!key?.startsWith(WORKSHOP_KEY)) return null;
  // A key is read like an address is: a forged one (an id or version that is not valid) is none.
  const rest = key.slice(WORKSHOP_KEY.length);
  const at = rest.indexOf('@');
  const id = at < 0 ? rest : rest.slice(0, at);
  const query = `?tank=${encodeURIComponent(id)}${
    at < 0 ? '' : `&version=${encodeURIComponent(rest.slice(at + 1))}`
  }`;
  return parseWorkshopReference(query);
}

/**
 * The key of the tank an editor or arena address names: a library tank (`?tank=local:<id>`, the
 * bare id) or a workshop tank (`?tank=<id>[&version=<n>]`), or null when it names none or a
 * spelling that is neither (a bad id, a repeated part). `arena`: the address is the arena's, which
 * may name the opponent too (`enemy=<id>[&enemy-version=<n>]`): the key then holds both
 * (`arenaKey`; the editor's address ignores `enemy`).
 */
export function parseAddressTank(search: string, arena = false): string | null {
  const local = parseLocalTank(search);
  const text = search.startsWith('?') ? search : `?${search}`;
  const ref = local === null ? parseWorkshopReference(text) : null;
  const tank = local ?? (ref ? workshopTankKey(ref) : null);
  if (!arena) return tank;
  // The arena's address may name the opponent too (`enemy=<id>[&enemy-version=<n>]`, decision 3).
  const params = new URLSearchParams(text);
  const enemies = params.getAll('enemy'),
    versions = params.getAll('enemy-version');
  // A built-in tank (`enemy=builtin:<id>`) has no version.
  const builtin =
    enemies.length === 1 && versions.length === 0 && enemies[0].startsWith(BUILTIN_PREFIX)
      ? enemies[0].slice(BUILTIN_PREFIX.length)
      : null;
  if (builtin !== null)
    return arenaKey(tank, isWorkshopId(builtin) ? builtinTankKey(builtin) : null);
  const opponent =
    enemies.length === 1 && versions.length <= 1
      ? parseWorkshopReference(
          `?tank=${encodeURIComponent(enemies[0])}${
            versions.length === 1 ? `&version=${encodeURIComponent(versions[0])}` : ''
          }`,
        )
      : null;
  return arenaKey(tank, opponent ? workshopTankKey(opponent) : null);
}

/**
 * A built-in tank as the arena's opponent (`enemy=builtin:<id>`, decision 196, plan section 4): its
 * key starts with a character no address can carry, so it is never taken for a library or workshop
 * tank's. Built-in ids have the shape of a workshop id, and the prefix, which no workshop id can
 * hold, is what tells them apart.
 */
const BUILTIN_KEY = '\u0000builtin:';
const BUILTIN_PREFIX = 'builtin:';
export function builtinTankKey(id: string): string {
  return `${BUILTIN_KEY}${id}`;
}
/** The built-in tank id a key names, or null for any other key (or an id of a wrong shape). */
export function builtinIdOfKey(key: string | null | undefined): string | null {
  if (!key?.startsWith(BUILTIN_KEY)) return null;
  const id = key.slice(BUILTIN_KEY.length);
  return isWorkshopId(id) ? id : null;
}

/**
 * The arena's address names up to two tanks: the one driven (`tank=`) and the opponent (`enemy=`,
 * a workshop tank, or a built-in one as `builtin:<id>`). Both travel as the one key the history
 * carries: the driven tank's key (none: empty), then a separator no library id can hold and the
 * opponent's key. Null when the address names neither.
 */
const ENEMY_PART = '\u0001enemy:';
export function arenaKey(tank: string | null, enemy: string | null): string | null {
  if (enemy === null) return tank;
  return `${tank ?? ''}${ENEMY_PART}${enemy}`;
}
/** The two keys an arena key holds: the driven tank's and the opponent's (null: none). */
export function splitArenaKey(key: string | null | undefined): {
  tank: string | null;
  enemy: string | null;
} {
  if (key === null || key === undefined) return { tank: null, enemy: null };
  const at = key.indexOf(ENEMY_PART);
  if (at < 0) return { tank: key, enemy: null };
  return { tank: at === 0 ? null : key.slice(0, at), enemy: key.slice(at + ENEMY_PART.length) };
}

/**
 * The address as written to the browser: the path, and the tank the editor or arena shows (by its
 * key). An id can hold any character (an imported file chooses it), so a library id is escaped:
 * `A+B` would read back as `A B`.
 */
export function addressText(address: FrameAddress, tank: string | null = null): string {
  // In the workshop the "tank" the sequencer carries is the tail of the address: where in the
  // area the frame stands (`workshop-address.ts`), already in its one spelling.
  if (address === '/workshop') return `${address}${tank ?? ''}`;
  const query: string[] = [];
  // Only the arena names an opponent; the editor's address takes the tank of a key that holds one.
  const { tank: driven, enemy } = splitArenaKey(tank);
  if (driven !== null && (address === '/editor' || address === '/arena')) {
    const ref = workshopReferenceOfKey(driven);
    if (ref) {
      query.push(`tank=${ref.id}`);
      if (ref.version !== undefined) query.push(`version=${ref.version}`);
    } else query.push(`tank=local:${encodeURIComponent(driven)}`);
  }
  const opponent = address === '/arena' ? workshopReferenceOfKey(enemy) : null;
  if (opponent) {
    query.push(`enemy=${opponent.id}`);
    if (opponent.version !== undefined) query.push(`enemy-version=${opponent.version}`);
  }
  // A built-in tank is named `builtin:<id>`, as a library tank is `local:<id>` (decision 196).
  const builtin = address === '/arena' ? builtinIdOfKey(enemy) : null;
  if (builtin !== null) query.push(`enemy=${BUILTIN_PREFIX}${builtin}`);
  return query.length > 0 ? `${address}?${query.join('&')}` : address;
}

/** The screen a freshly loaded page shows once the start screen is done. */
export function entryScreen(
  pathname: string,
): 'menu' | 'creator' | 'library' | 'arena' | 'workshop' {
  const address = parseAddress(pathname);
  if (address === '/editor') return 'creator';
  if (address === '/workshop') return 'workshop';
  return address === '/library' ? 'library' : address === '/arena' ? 'arena' : 'menu';
}

/**
 * Decide what the frame does when Back or Forward lands on `target`.
 * `returnTo` is the screen the editor was opened from (null when no editor is open).
 * A path the frame does not know (`null`) is refused. `editorRun`: the run shown was started from
 * the editor (quick play, row F7), which the editor's address leaves it for.
 */
export function popAction(
  current: FrameScreen,
  returnTo: FrameScreen | null,
  target: FrameAddress | null,
  editorRun = false,
): PopAction {
  if (!target) return 'refuse';
  if (target === addressOf(current)) return 'none';
  if (current === 'creator') {
    // Only the address of the place the editor came from can take it back there, and only
    // through the same request as the editor's own buttons.
    if (!returnTo || addressOf(returnTo) !== target) return 'refuse';
    return 'request-exit';
  }
  // `/editor` with nothing else is a new tank (plan, section 4). Nothing in the menu, My tanks or
  // the arena is lost by leaving, so each goes wherever the address says.
  if (current === 'game') {
    // A run in progress is kept, except that a run started from the editor goes back to it.
    return editorRun && target === '/editor' ? 'open-editor' : 'refuse';
  }
  return target === '/' ? 'open-menu' : OPEN[target];
}
