import {
  parseRememberedTier,
  rememberedTierText,
  WORKSHOP_TIER_KEY,
} from '../core/workshop-memory';

/** The browser's storage, or nothing where it is blocked (a private window, a policy). */
function storage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The tier looked at last on this device; null when none is remembered or storage is not there. */
export function rememberedTier(from = storage()): number | 'all' | null {
  try {
    return parseRememberedTier(from?.getItem(WORKSHOP_TIER_KEY));
  } catch {
    return null;
  }
}

/** Remember the tier looked at; a storage that refuses is not an error. */
export function rememberTier(tier: number | 'all', to = storage()): void {
  try {
    to?.setItem(WORKSHOP_TIER_KEY, rememberedTierText(tier));
  } catch {
    // Nothing to do: the next visit opens on All.
  }
}
