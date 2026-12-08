import {
  isPackWeek,
  isWorkshopId,
  MAX_SEARCH_LENGTH,
  WORKSHOP_SORTS,
  WORKSHOP_TYPES,
} from './workshop-api';
import type { WorkshopSort, WorkshopType } from './workshop-api';
import { DEFAULT_WORKSHOP_SORT } from './workshop-api';
import { TIER_COUNT } from './tiers';

/**
 * The addresses inside the workshop area (docs/v2-plan.md, section 4; decisions 3, 107, 122). The
 * frame shows one area, `/workshop`; where in it the player is (the list, a tank, a publisher) is
 * the rest of the address, which the frame carries beside the area as a *tail* (the sequencer's
 * "detail" of an address, as the tank is for the editor). Pure data, no browser.
 *
 *   /workshop                                        Browse, with filters in the query
 *   /workshop?tier=3&type=both&q=foam&sort=updated   the same, filtered
 *   /workshop/tank/<id>                              one tank, latest version
 *   /workshop/tank/<id>/version/<n>                  one version of a tank
 *   /workshop/user/<id>[?name=<handle>&tier=2&...]   one publisher, by id; the name is ignored
 *   /workshop/packs                                  the weekly packs, this week's first
 *   /workshop/packs/2026-12-04                       the pack of that Friday (decision 111)
 *
 * Every place has one spelling (`workshopTail`): a parts in a fixed order, a default left out, a
 * part that means nothing dropped. A tail that is read and written again is the same tail, so the
 * frame can compare the address with what it shows.
 */

/** The workshop's own address. */
export const WORKSHOP_ADDRESS = '/workshop';

/** The filters of a list. */
export interface WorkshopFilters {
  /**
   * `'all'` is the "All" button (decision 107); `null` is no tier in the address, which opens on
   * the tier looked at last (decision 97), All the first time.
   */
  tier: number | 'all' | null;
  /** `null`: any type. */
  type: WorkshopType | null;
  /** The search box; empty for none. */
  q: string;
  sort: WorkshopSort;
}

export const NO_FILTERS: WorkshopFilters = {
  tier: null,
  type: null,
  q: '',
  sort: DEFAULT_WORKSHOP_SORT,
};

export type WorkshopPlace =
  | { page: 'browse'; filters: WorkshopFilters }
  | { page: 'tank'; id: string; version: number | null }
  /** The weekly packs; `week` is the pack's date (decision 111), `null` for this week's (the newest). */
  | { page: 'packs'; week: string | null }
  /** `name` is shown in the address and ignored by the server (decision 122). */
  | { page: 'publisher'; id: string; name: string | null; filters: WorkshopFilters };

export const BROWSE_PLACE: WorkshopPlace = { page: 'browse', filters: NO_FILTERS };

/** The longest publisher name the address keeps; a handle is at most 32 characters (decision 121). */
export const MAX_ADDRESS_NAME = 64;

/**
 * `text` cut to `max` UTF-16 units, never in the middle of a surrogate pair: half of one makes
 * `encodeURIComponent` throw when the address is written.
 */
function clip(text: string, max: number): string {
  const cut = text.slice(0, max),
    last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** The search as written: trimmed, runs of white space one space, at most the API's length. */
export function cleanSearch(text: string): string {
  return clip(text.replace(/\s+/g, ' ').trim(), MAX_SEARCH_LENGTH).trim();
}

function readFilters(query: URLSearchParams, withSearch: boolean): WorkshopFilters {
  const tier = query.get('tier'),
    type = query.get('type'),
    sort = query.get('sort');
  return {
    tier:
      tier === 'all'
        ? 'all'
        : tier !== null && /^[1-9]$/.test(tier) && Number(tier) <= TIER_COUNT
          ? Number(tier)
          : null,
    type: WORKSHOP_TYPES.includes(type as WorkshopType) ? (type as WorkshopType) : null,
    q: withSearch ? cleanSearch(query.get('q') ?? '') : '',
    sort: WORKSHOP_SORTS.includes(sort as WorkshopSort)
      ? (sort as WorkshopSort)
      : DEFAULT_WORKSHOP_SORT,
  };
}

function writeFilters(filters: WorkshopFilters, withSearch: boolean): string[] {
  const parts: string[] = [];
  if (filters.tier !== null) parts.push(`tier=${filters.tier}`);
  if (filters.type !== null) parts.push(`type=${filters.type}`);
  const q = withSearch ? cleanSearch(filters.q) : '';
  if (q) parts.push(`q=${encodeURIComponent(q)}`);
  if (filters.sort !== DEFAULT_WORKSHOP_SORT) parts.push(`sort=${filters.sort}`);
  return parts;
}

const WHOLE = /^[1-9]\d{0,8}$/;

/**
 * The place a path and query name inside the workshop, or null when they name none (a path that is
 * not `/workshop` or under it, an id that is no id, a part that does not exist).
 */
export function parseWorkshopPlace(pathname: string, search = ''): WorkshopPlace | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path !== WORKSHOP_ADDRESS && !path.startsWith(`${WORKSHOP_ADDRESS}/`)) return null;
  const parts = path.slice(WORKSHOP_ADDRESS.length).split('/').slice(1),
    query = new URLSearchParams(search);
  if (parts.length === 0) return { page: 'browse', filters: readFilters(query, true) };
  let id: string;
  try {
    id = decodeURIComponent(parts[1] ?? '');
  } catch {
    return null;
  }
  if (parts[0] === 'tank' && isWorkshopId(id)) {
    if (parts.length === 2) return { page: 'tank', id, version: null };
    if (parts.length === 4 && parts[2] === 'version' && WHOLE.test(parts[3]))
      return { page: 'tank', id, version: Number(parts[3]) };
    return null;
  }
  if (parts[0] === 'packs' && parts.length <= 2) {
    if (parts.length === 1) return { page: 'packs', week: null };
    return isPackWeek(id) ? { page: 'packs', week: id } : null;
  }
  if (parts[0] === 'user' && parts.length === 2 && isWorkshopId(id)) {
    const name = clip((query.get('name') ?? '').replace(/\s+/g, ' ').trim(), MAX_ADDRESS_NAME);
    return { page: 'publisher', id, name: name || null, filters: readFilters(query, false) };
  }
  return null;
}

/**
 * The tail of a place: what follows `/workshop` in its address, in its one spelling. Browse with no
 * filters is the empty tail.
 */
export function workshopTail(place: WorkshopPlace): string {
  const query = (parts: string[]) => (parts.length > 0 ? `?${parts.join('&')}` : '');
  if (place.page === 'browse') return query(writeFilters(place.filters, true));
  if (place.page === 'tank')
    return `/tank/${place.id}${place.version === null ? '' : `/version/${place.version}`}`;
  if (place.page === 'packs') return `/packs${place.week === null ? '' : `/${place.week}`}`;
  const name = place.name === null ? '' : clip(place.name.trim(), MAX_ADDRESS_NAME);
  return `/user/${place.id}${query([
    ...(name ? [`name=${encodeURIComponent(name)}`] : []),
    ...writeFilters(place.filters, false),
  ])}`;
}

/** The place a tail names; the list with no filters for a tail that names none. */
export function workshopPlaceOf(tail: string | null | undefined): WorkshopPlace {
  const text = tail ?? '',
    at = text.indexOf('?'),
    path = at < 0 ? text : text.slice(0, at);
  return (
    parseWorkshopPlace(`${WORKSHOP_ADDRESS}${path}`, at < 0 ? '' : text.slice(at)) ?? BROWSE_PLACE
  );
}

/** The canonical tail of a page's path and query (what the frame compares with what it shows). */
export function canonicalWorkshopTail(pathname: string, search: string): string {
  return workshopTail(parseWorkshopPlace(pathname, search) ?? BROWSE_PLACE);
}

/** The filters of the place that has some (the list and the publisher's page). */
export function placeFilters(place: WorkshopPlace): WorkshopFilters | null {
  return place.page === 'tank' || place.page === 'packs' ? null : place.filters;
}
