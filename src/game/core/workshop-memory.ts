import { TIER_COUNT } from './tiers';

/**
 * What the workshop remembers on a device (decision 97): the tier looked at last, which is where
 * Browse opens when its address names none. It is a convenience: whatever is stored, a missing,
 * unreadable or odd value is "nothing remembered", and the workshop opens on All (decision 107).
 */

export const WORKSHOP_TIER_KEY = 'soaptank.workshop.tier.v1';

/** The tier a stored text names: 1 to the top tier or `all`; null for anything else. */
export function parseRememberedTier(text: string | null | undefined): number | 'all' | null {
  if (text === 'all') return 'all';
  if (text == null || !/^[1-9]$/.test(text)) return null;
  return Number(text) <= TIER_COUNT ? Number(text) : null;
}

/** The text stored for a tier. */
export function rememberedTierText(tier: number | 'all'): string {
  return String(tier);
}
