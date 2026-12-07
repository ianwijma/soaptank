import { TIER_COUNT } from './tiers';
import type { WorkshopFilters } from './workshop-address';
import type { WorkshopSort, WorkshopType } from './workshop-api';

/**
 * What the Browse page says in words (plan, workstream G; mockup `browse.png` variant A; decisions
 * 91, 97 to 100, 107). Pure data: the choices of each filter, their labels, and how a failed call
 * reads. The page itself is `components/workshop/browse-page.tsx`.
 */

/** How long a pause in typing is before the search goes into the address. UNCONFIRMED starting value. */
export const SEARCH_DEBOUNCE_MS = 400;

/** The tier buttons, "All" first (decision 107), then 1 to the last tier. */
export const TIER_CHOICES: readonly (number | 'all')[] = [
  'all',
  ...Array.from({ length: TIER_COUNT }, (_, index) => index + 1),
];

/** The type choices (decision 99): "Any" is no filter; "Both" is the tanks marked for both roles. */
export const TYPE_CHOICES: readonly { value: WorkshopType | null; label: string }[] = [
  { value: null, label: 'Any' },
  { value: 'player', label: 'Player' },
  { value: 'enemy', label: 'Enemy' },
  { value: 'both', label: 'Both' },
];

/** The four sorts the API has, in the order the plan names them. */
export const SORT_CHOICES: readonly { value: WorkshopSort; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'updated', label: 'Latest updated' },
  { value: 'most-used', label: 'Most used overall' },
  { value: 'most-used-recent', label: 'Most used recently' },
];

/** "412 tanks", "1 tank", "No tanks". */
export function countText(total: number): string {
  return total === 0
    ? 'No tanks'
    : `${total.toLocaleString('en-US')} tank${total === 1 ? '' : 's'}`;
}

/** What the list's count line says about the filters: "in Tier 5" or "of every tier". */
export function scopeText(tier: number | 'all'): string {
  return tier === 'all' ? 'in all tiers' : `in Tier ${tier}`;
}

/** The answer to "nothing here": the list is empty with these filters. */
export function emptyText(
  filters: WorkshopFilters,
  tier: number | 'all',
): {
  title: string;
  body: string;
} {
  if (filters.q !== '')
    return {
      title: 'No tanks found',
      body: 'Nothing matches that search. Try a part of a tank name or of a publisher name.',
    };
  if (tier !== 'all')
    return {
      title: `No tanks in Tier ${tier} yet`,
      body: 'Nobody has published one here. Be the first: build one in the editor.',
    };
  return {
    title: 'No tanks yet',
    body: 'Nobody has published a tank yet. Be the first: build one in the editor.',
  };
}

/**
 * What the page says when a call failed (`kind` is the client's failure: "off", "unreachable", ...).
 * Everything but "unreachable" is the workshop's own fault.
 */
export function failureText(kind: string | null): { title: string; body: string } {
  if (kind === 'off')
    return {
      title: 'The workshop is switched off',
      body: 'This copy of the game has no workshop address. The rest of the game works as always.',
    };
  return {
    title: "The workshop can't be reached",
    body:
      kind === 'unreachable' || kind === null
        ? 'Check your connection and try again. The game, your library and your subscribed tanks work without it.'
        : 'The workshop did not answer properly. Try again in a little while. The game works without it.',
  };
}
