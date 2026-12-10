import { buildIdentity, canonicalBuild, marksOfDesign } from './tank-build';
import { decodeBuildCode, isBuildCode } from './tank-code-v2';
import { isWorkshopId } from './workshop-api';
import type { Profile, TankDesign } from './types';

/**
 * Which of the player's own library tanks they published, and the newest version they published of
 * each (plan, workstream G8: "an own published tank opens a next-version working copy"). The
 * publish flow records a link with `recordPublished` after the workshop accepted a version; nothing
 * else writes one. Pure; the profile keeps the list (`Profile.published`), per slot.
 */
export interface PublishedLink {
  /** The workshop's id of the tank. */
  id: string;
  /** The id of the tank in the player's library. */
  localId: string;
  /** The newest version the player published of it. */
  version: number;
  /** The name it was published under: it is permanent, and the library name may differ. */
  name?: string;
  /**
   * What the parts of the tank were when this version was published (`partsIdentity`), so Share
   * can tell a tank that is still that version from one changed since. Absent on a link made
   * before it was kept: that tank is taken as unchanged (UNCONFIRMED).
   */
  identity?: string;
  /**
   * The roles this version was published for (`rolesName`), kept beside the identity for Share
   * alone (decision 177): a change of only the role boxes since counts as a change. Absent on a link
   * made before it was kept: the roles are taken as unchanged.
   */
  roles?: PublishedRoles;
}

/** The two role marks of a tank as one word: usable as an enemy, by the player, or both. */
export type PublishedRoles = 'enemy' | 'player' | 'both';
const ROLES: readonly string[] = ['enemy', 'player', 'both'];

/**
 * The version label under the editor's tank name (plan, workstream E, "Top left": "The tank's name
 * and its current version … A tank that was never published shows 'Not published'"): the newest
 * version the player published, written as the tank page writes a version ("v3"). A tank changed
 * since (parts or roles; `changedSincePublished`, the test Share uses) keeps showing that version
 * with a mark: "v3, changed" (decision 182). No version, or one that is no version number, is "Not
 * published", whatever `changed` says.
 */
export function publishedVersionLabel(version: number | null | undefined, changed = false): string {
  return typeof version === 'number' && Number.isInteger(version) && version >= 1
    ? changed
      ? `v${version}, changed`
      : `v${version}`
    : 'Not published';
}
export function rolesName(marks: { enemy: boolean; player: boolean }): PublishedRoles | undefined {
  return marks.enemy && marks.player
    ? 'both'
    : marks.player
      ? 'player'
      : marks.enemy
        ? 'enemy'
        : undefined;
}

/** A tank, of which only the parts count here. */
type PartsOf = Pick<TankDesign, 'parts'> & Partial<TankDesign>;

/**
 * The roles a tank holds, for Share's comparison with the roles published (decision 177): the
 * marks of its code while the code still belongs to its role (a design holds one role, `avatar`;
 * both marks live only in the code), else the one role of the design. Undefined when the tank says
 * neither. This is not part of the build's identity, which ignores the roles (plan, section 9).
 */
export function rolesOf(
  tank: Partial<Pick<TankDesign, 'avatar' | 'sourceCode' | 'parts'>>,
): PublishedRoles | undefined {
  if (tank.avatar === undefined) return undefined;
  try {
    if (tank.sourceCode && isBuildCode(tank.sourceCode)) {
      const marks = decodeBuildCode(tank.sourceCode);
      // A code whose parts are no longer the tank's is not its code (as `savedRoles` reads it).
      const same =
        tank.parts === undefined ||
        JSON.stringify(marks.parts) ===
          JSON.stringify(canonicalBuild(tank.parts, marksOfDesign(tank.avatar)).parts);
      if (same && marks.player === tank.avatar) return rolesName(marks);
    }
  } catch {
    // A code that cannot be read holds no roles: the design's own role stands.
  }
  return tank.avatar ? 'player' : 'enemy';
}

/**
 * The identity of a tank's parts alone: the same build gives the same text whatever its name,
 * author, id or roles are. Undefined for a tank whose parts cannot be made into a build.
 */
export function partsIdentity(tank: PartsOf): string | undefined {
  try {
    return buildIdentity(canonicalBuild(tank.parts, marksOfDesign(false)));
  } catch {
    return undefined;
  }
}

/**
 * The same identity for a tank held as a code (a subscription): equal to `partsIdentity` of the
 * tank the code makes. Undefined for a code that cannot be read.
 */
export function codeIdentity(code: string): string | undefined {
  try {
    return buildIdentity({ ...decodeBuildCode(code), ...marksOfDesign(false) });
  } catch {
    return undefined;
  }
}

/** A published name is at most this long (the server's limit, in UTF-16 units to be safe). */
const NAME_UNITS = 100;
/** An identity is a 128-bit hash in hex. */
const IDENTITY = /^[0-9a-f]{32}$/;

const MAX_VERSION = 999_999_999;
/** A profile keeps at most this many links: one per own tank. */
export const PUBLISHED_MAX = 200;

/**
 * The profile with a published version noted: a new link, or the newer version on the old one.
 * The name stays what it was when none is given, and so does the identity of the parts: a publish
 * gives the identity of what it sent (`partsIdentity`), a link only moved to a saved copy of the
 * tank gives none and keeps the one of the version published (`null`: a publish whose parts have no
 * identity, which drops the old one). A profile with all its links takes
 * the new one and lets go of the oldest: a publish that went through is never left unnoted.
 */
export function recordPublished(
  profile: Profile,
  localId: string,
  id: string,
  version: number,
  name?: string,
  identity?: string | null,
  roles?: PublishedRoles,
): Profile {
  if (!isWorkshopId(id) || !Number.isInteger(version) || version < 1 || version > MAX_VERSION)
    return profile;
  if (!profile.tanks.some((tank) => tank.id === localId)) return profile;
  const before = profile.published.find((link) => link.id === id);
  const others = profile.published.filter((link) => link.id !== id && link.localId !== localId);
  const kept = others.slice(Math.max(0, others.length - PUBLISHED_MAX + 1));
  const shown =
    name !== undefined && name !== '' && name.length <= NAME_UNITS ? name : before?.name;
  // `null`: a publish whose parts have no identity: the old one stands for an older version.
  const heldIdentity =
    identity === null
      ? undefined
      : identity !== undefined && IDENTITY.test(identity)
        ? identity
        : before?.identity;
  // The roles of the version published; a link only moved to a saved copy keeps the old ones.
  const heldRoles = roles !== undefined && ROLES.includes(roles) ? roles : before?.roles;
  return {
    ...profile,
    published: [
      ...kept,
      {
        id,
        localId,
        // Never an older version than the one noted already.
        version: Math.max(version, before?.version ?? 0),
        ...(shown !== undefined ? { name: shown } : {}),
        ...(heldIdentity !== undefined ? { identity: heldIdentity } : {}),
        ...(heldRoles !== undefined ? { roles: heldRoles } : {}),
      },
    ],
  };
}

/** The link of an own tank of this workshop id, if its library tank is still there. */
export function ownPublished(
  profile: { readonly published: readonly PublishedLink[]; readonly tanks: readonly TankDesign[] },
  id: string,
): { link: PublishedLink; tank: TankDesign } | null {
  const link = profile.published.find((held) => held.id === id);
  const tank = link && profile.tanks.find((held) => held.id === link.localId);
  return link && tank ? { link, tank } : null;
}

/**
 * The link the editor's work belongs to: the one for the workshop id it already follows
 * (`publishedId`, set after the first save or publish from this editor), else the one of the
 * player's own library tank the editor was opened on (`ownTank`). A save writes a new library tank
 * each time, so the second finds its link by the workshop id, not by the id the editor opened on.
 *
 * `ownTank` is given only by the way the editor was opened: on a tank of the player's library. It is
 * never the id of a tank that came from a code or a workshop page, because that id is not the
 * player's: an old-format code keeps the id it was made with, and every player's ids start at the
 * same number, so it often equals the id of an own, published tank (a link by that id would put
 * another player's build on the player's own workshop tank).
 */
export function editedLink(
  profile: { readonly published: readonly PublishedLink[] },
  editor: { ownTank?: string; publishedId?: string },
): PublishedLink | undefined {
  return (
    (editor.publishedId !== undefined
      ? profile.published.find((held) => held.id === editor.publishedId)
      : undefined) ??
    (editor.ownTank !== undefined
      ? profile.published.find((held) => held.localId === editor.ownTank)
      : undefined)
  );
}

/**
 * What Share gives for a tank of the player's own (plan, section 4, "Share button"): the workshop
 * link of the published tank while the tank is still the version published, else its code, with the
 * reason. A link that holds no identity (made before it was kept) counts as unchanged.
 */
export type OwnShare =
  | { kind: 'link'; id: string; version: number }
  | { kind: 'code'; reason: 'unpublished' | 'changed' };
export function ownShare(
  link: Pick<PublishedLink, 'id' | 'version' | 'identity' | 'roles'> | null | undefined,
  tank: PartsOf,
): OwnShare {
  if (!link) return { kind: 'code', reason: 'unpublished' };
  if (changedSincePublished(link, tank)) return { kind: 'code', reason: 'changed' };
  return { kind: 'link', id: link.id, version: link.version };
}

/**
 * Whether a tank is no longer the version its link says was published: its parts differ from the
 * published ones, or only its roles do (decision 177). One test for Share (`ownShare`) and for the
 * editor's version label (decision 182), so the two never disagree. A change undone back to the
 * published build and roles is no change. A link that holds no identity (or no roles), made before
 * it was kept, counts as unchanged there. No link: nothing was published, so nothing changed.
 */
export function changedSincePublished(
  link: Pick<PublishedLink, 'identity' | 'roles'> | null | undefined,
  tank: PartsOf,
): boolean {
  if (!link) return false;
  if (link.identity !== undefined && partsIdentity(tank) !== link.identity) return true;
  // A change of only the role boxes counts as a change too (decision 177), until it is published again.
  if (link.roles !== undefined) {
    const now = rolesOf(tank);
    if (now !== undefined && now !== link.roles) return true;
  }
  return false;
}

/**
 * A stored list: well-formed links of tanks the library still has, once per workshop id and once
 * per library tank (the first), at most `PUBLISHED_MAX`.
 */
export function validPublished(value: unknown, tanks: readonly TankDesign[]): PublishedLink[] {
  if (!Array.isArray(value)) return [];
  const own = new Set(tanks.map((tank) => tank.id));
  const ids = new Set<string>(),
    locals = new Set<string>();
  const kept: PublishedLink[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const { id, localId, version, name, identity, roles } = entry as Record<string, unknown>;
    if (!isWorkshopId(id) || typeof localId !== 'string' || !own.has(localId)) continue;
    if (!Number.isInteger(version) || (version as number) < 1 || (version as number) > MAX_VERSION)
      continue;
    if (ids.has(id) || locals.has(localId)) continue;
    ids.add(id);
    locals.add(localId);
    kept.push({
      id,
      localId,
      version: version as number,
      ...(typeof name === 'string' && name !== '' && name.length <= NAME_UNITS ? { name } : {}),
      ...(typeof identity === 'string' && IDENTITY.test(identity) ? { identity } : {}),
      ...(typeof roles === 'string' && ROLES.includes(roles)
        ? { roles: roles as PublishedRoles }
        : {}),
    });
    if (kept.length >= PUBLISHED_MAX) break;
  }
  return kept;
}
