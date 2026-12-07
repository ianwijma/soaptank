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
}

const MAX_VERSION = 999_999_999;
/** A profile keeps at most this many links: one per own tank. */
export const PUBLISHED_MAX = 200;

/** The profile with a published version noted: a new link, or the newer version on the old one. */
export function recordPublished(
  profile: Profile,
  localId: string,
  id: string,
  version: number,
): Profile {
  if (!isWorkshopId(id) || !Number.isInteger(version) || version < 1 || version > MAX_VERSION)
    return profile;
  if (!profile.tanks.some((tank) => tank.id === localId)) return profile;
  const others = profile.published.filter((link) => link.id !== id && link.localId !== localId);
  if (others.length >= PUBLISHED_MAX) return profile;
  return { ...profile, published: [...others, { id, localId, version }] };
}

/** The link of an own tank of this workshop id, if its library tank is still there. */
export function ownPublished(
  profile: Pick<Profile, 'published' | 'tanks'>,
  id: string,
): { link: PublishedLink; tank: TankDesign } | null {
  const link = profile.published.find((held) => held.id === id);
  const tank = link && profile.tanks.find((held) => held.id === link.localId);
  return link && tank ? { link, tank } : null;
}

/**
 * The link the editor's work belongs to: the one for the workshop id it already follows
 * (`publishedId`, set after the first save or publish from this editor), else the one of the library
 * tank the editor was opened on. A save writes a new library tank each time, so the second finds its
 * link by the workshop id, not by the id the editor opened on.
 */
export function editedLink(
  profile: Pick<Profile, 'published'>,
  editor: { initialId: string; publishedId?: string },
): PublishedLink | undefined {
  return (
    (editor.publishedId !== undefined
      ? profile.published.find((held) => held.id === editor.publishedId)
      : undefined) ?? profile.published.find((held) => held.localId === editor.initialId)
  );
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
    const { id, localId, version } = entry as Record<string, unknown>;
    if (!isWorkshopId(id) || typeof localId !== 'string' || !own.has(localId)) continue;
    if (!Number.isInteger(version) || (version as number) < 1 || (version as number) > MAX_VERSION)
      continue;
    if (ids.has(id) || locals.has(localId)) continue;
    ids.add(id);
    locals.add(localId);
    kept.push({ id, localId, version: version as number });
    if (kept.length >= PUBLISHED_MAX) break;
  }
  return kept;
}
