import {
  PROFILE_UPGRADES,
  PROFILE_VERSION,
  type ProfileUpgradeStep,
} from '../core/profile-upgrade';
import {
  BUILTIN_TANK_IDS,
  defaultProfile,
  restoreSettings,
  validateDesign,
  validateSettings,
} from '../core/profile-validation';
import type { Profile, TankDesign } from '../core/types';
import { difficulty } from '../data/catalog';
import { normalizeDesign } from '../simulation/design-stats';
import {
  loadInMemoryProfile,
  loadSelectedProfile,
  loadSlot,
  saveSelectedProfile,
  type SlotExpectation,
} from './profile-slots';

// The validation lives in the core so a `.soapprofile` import shares it; these stay importable here.
export { defaultProfile, restoreSettings, validateDesign, validateSettings };

/** A valid creator export is a fresh local design, including edits of saved tanks. */
export function saveCreatedTank(profile: Profile, design: TankDesign) {
  const tank: TankDesign = {
    ...design,
    sourceCode: undefined,
    difficulty: difficulty(design),
    id: `L${profile.nextTankId}`,
  };
  const tanks = [...profile.tanks.filter((previous) => previous.id !== tank.id), tank];
  return {
    tank,
    profile: {
      ...profile,
      tanks,
      nextTankId: profile.nextTankId + 1,
      achievements:
        tanks.filter((tank) => !BUILTIN_TANK_IDS.has(tank.id)).length >= 3
          ? [...new Set([...profile.achievements, 'Tank Creator'])]
          : profile.achievements,
    },
  };
}
/** An ID is reserved before checking empty fields, including failed submissions. */
export function submitCreatedTank(profile: Profile, design: TankDesign) {
  if (!design.parts.length || design.author === '' || design.name === '')
    return { tank: null, profile: { ...profile, nextTankId: profile.nextTankId + 1 } };
  return saveCreatedTank(profile, design);
}
/**
 * `submitCreatedTank` for a save that must also be installed (the editor opened from a run): the
 * tank goes to `install` first, which answers whether the World accepted it. A refusal stores
 * nothing: the profile comes back unchanged (not even a reserved id) and the editor stays open.
 */
export function submitCreatedTankWith(
  profile: Profile,
  design: TankDesign,
  install: (tank: TankDesign) => boolean,
) {
  const saved = submitCreatedTank(profile, design);
  if (saved.tank && !install(saved.tank)) return { refused: true as const, profile };
  return { refused: false as const, ...saved };
}
/**
 * The profile of the slot the game plays (see `profile-slots.ts`). `steps` and `current` default
 * to the real chain; tests pass their own.
 */
export function loadProfile(
  steps: readonly ProfileUpgradeStep[] = PROFILE_UPGRADES,
  current: number = PROFILE_VERSION,
): Profile {
  try {
    return loadSelectedProfile({ steps, current }).profile;
  } catch {
    return defaultProfile();
  }
}
/**
 * Exactly the given slot's profile (the one the player chose with Play: the slot and the record it
 * held), bound for saving; null when it no longer loads or holds something else. A null slot is the
 * in-memory profile that never saves.
 */
export function loadProfileOfSlot(
  slot: number | null,
  expected: SlotExpectation | null,
  steps: readonly ProfileUpgradeStep[] = PROFILE_UPGRADES,
  current: number = PROFILE_VERSION,
): Profile | null {
  try {
    if (slot === null) return loadInMemoryProfile();
    if (!expected) return null;
    return loadSlot(slot, expected, { steps, current })?.profile ?? null;
  } catch {
    return null;
  }
}
/** Saves only a profile of the game that is bound (same id): a left game's callback is refused. */
export function saveProfile(profile: Profile): boolean {
  try {
    return saveSelectedProfile(profile);
  } catch {
    return false;
  }
}
export function exportDesign(design: TankDesign) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(design, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = `${design.name.replace(/[^a-z0-9_-]/gi, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function importDesign(text: string): TankDesign {
  const value = JSON.parse(text);
  if (!validateDesign(value))
    throw new Error('This file does not contain a valid local tank design.');
  return normalizeDesign(value);
}
