import { takeLibraryId } from '../core/library-id';
import { ownKey, stampLibrary } from '../core/library-order';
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
import { withoutRemixMark } from '../core/remix-mark';
import type { Profile, TankDesign } from '../core/types';
import { viewerTankExists } from '../core/viewer-storage';
import { difficulty } from '../data/catalog';
import { normalizeDesign } from '../simulation/design-stats';
import { savedTankName } from '../simulation/editor-save';
import {
  loadInMemoryProfile,
  loadSelectedProfile,
  loadSlot,
  saveSelectedProfile,
  type SlotExpectation,
} from './profile-slots';
import { withNewSourceCode } from './tank-code';
import { savedRoles } from './tank-code-build';

// The validation lives in the core so a `.soapprofile` import shares it; these stay importable here.
export { defaultProfile, restoreSettings, validateDesign, validateSettings };

const bothRoles = (design: TankDesign) => {
  const roles = savedRoles(design);
  return roles !== null && roles.enemy && roles.player;
};

/**
 * A valid creator export is a fresh local design, including edits of saved tanks. With `now`, the
 * saved tank is the library's newest entry (decision 140: last changed or added first).
 */
export function saveCreatedTank(profile: Profile, design: TankDesign, now?: number) {
  const taken = takeLibraryId(profile);
  const tank: TankDesign = {
    ...design,
    // The one thing a code holds that the design does not is the second role mark (decision 40,
    // the editor's boxes): a code that still describes the tank and marks both roles is kept.
    // Any other code is dropped, as it says nothing the design's own role does not.
    sourceCode: bothRoles(design) ? design.sourceCode : undefined,
    difficulty: difficulty(design),
    id: taken.id,
  };
  const tanks = [...profile.tanks.filter((previous) => previous.id !== tank.id), tank];
  const saved: Profile = {
    ...profile,
    tanks,
    nextTankId: taken.nextTankId,
    achievements:
      tanks.filter((tank) => !BUILTIN_TANK_IDS.has(tank.id)).length >= 3
        ? [...new Set([...profile.achievements, 'Tank Creator'])]
        : profile.achievements,
  };
  return {
    tank,
    profile: now === undefined ? saved : stampLibrary(saved, ownKey(tank.id), now),
  };
}
/** An ID is reserved before checking empty fields, including failed submissions. */
export function submitCreatedTank(profile: Profile, design: TankDesign, now?: number) {
  if (!design.parts.length || design.author === '' || design.name === '')
    return { tank: null, profile: { ...profile, nextTankId: profile.nextTankId + 1 } };
  return saveCreatedTank(profile, design, now);
}
/**
 * A tank from a code or a file joins the library as the player's own (the code windows' "Copy to
 * library", the import of a file; decision 218). It gets a fresh library id (`takeLibraryId`), never
 * the id it came with, so it can not be taken for one of the player's own tanks that has that id.
 * The library already holding the same tank (the same author, name and build, as before) is left
 * as it is. A tank that joined is the library's newest entry (decision 140).
 */
export function importTank(profile: Profile, arriving: TankDesign, now: number): Profile {
  // It joins under its trimmed name (decision 224), and is looked for under that name too.
  // An arriving remix mark is dropped (decision 75): a tank file or code never brings one.
  const tank = { ...withoutRemixMark(arriving), name: savedTankName(arriving.name) };
  if (viewerTankExists(profile.tanks, tank)) return profile;
  const taken = takeLibraryId(profile);
  return stampLibrary(
    {
      ...profile,
      tanks: [...profile.tanks, { ...tank, id: taken.id }],
      nextTankId: taken.nextTankId,
    },
    ownKey(taken.id),
    now,
  );
}
/** What the save needs from its surroundings (the editor opened from a run). */
export interface InRunSave {
  /** Pure: would the World take this tank now? (`World.acceptsEdit` / `acceptsUpgrade`) */
  accepts: (tank: TankDesign) => boolean;
  /** In memory only: the live profile gets the library entry and the id counter. */
  adopt: (profile: Profile) => void;
  /**
   * Installs the tank; it was accepted before, so false is a bug. The install records the new
   * progression (`World.onProgression`), which writes the live profile. A browser that refuses
   * that write only shows "LOCAL SAVING UNAVAILABLE"; the save has happened in memory.
   */
  install: (tank: TankDesign) => boolean;
}
/**
 * `submitCreatedTank` for a save that must also be installed. Order: `accepts` (refused: nothing
 * changes anywhere), `adopt` (library and counter into the live profile), `install` (which writes
 * the profile). The profile is stored whole in one write, so every write after `adopt` holds the
 * library entry, the counter and the progression that points at the tank together, or fails as a
 * whole. `profile` is returned unchanged for `refused`.
 */
export function saveCreatedTankInRun(
  profile: Profile,
  design: TankDesign,
  run: InRunSave,
  now?: number,
) {
  const saved = submitCreatedTank(profile, design, now);
  if (!saved.tank) return { status: 'empty' as const, profile: saved.profile, tank: null };
  const { tank } = saved;
  if (!run.accepts(tank)) return { status: 'refused' as const, profile, tank: null };
  run.adopt(saved.profile);
  if (!run.install(tank))
    return { status: 'install-failed' as const, profile: saved.profile, tank: null };
  return { status: 'saved' as const, profile: saved.profile, tank };
}
/**
 * What a Save changed (`saved`, made from `base`) put onto `live`, the profile as it is when the
 * update runs: the tanks the Save added (never one `live` already holds by id, so no double), the
 * id counter (never lowered), the achievements it earned and the stamps of the tanks it added. Every
 * other field of `live`, and any change of these made meanwhile, stays. With `live` equal to `base`
 * the answer is `saved`.
 */
export function applySave(live: Profile, base: Profile, saved: Profile): Profile {
  if (live === base) return saved;
  const known = new Set(base.tanks.map((tank) => tank.id));
  const added = saved.tanks.filter((tank) => !known.has(tank.id));
  const fresh = added.filter((tank) => !live.tanks.some((held) => held.id === tank.id));
  const libraryChanged = { ...live.libraryChanged };
  for (const tank of fresh) {
    const stamp = saved.libraryChanged[ownKey(tank.id)];
    if (stamp !== undefined) libraryChanged[ownKey(tank.id)] = stamp;
  }
  return {
    ...live,
    tanks: fresh.length ? [...live.tanks, ...fresh] : live.tanks,
    nextTankId: Math.max(live.nextTankId, saved.nextTankId),
    achievements: [...new Set([...live.achievements, ...saved.achievements])],
    libraryChanged,
  };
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
    new Blob([JSON.stringify(withoutRemixMark(design), null, 2)], { type: 'application/json' }),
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
  // A file may hold an old-format code: it leaves as the new code of its parts (or none).
  return normalizeDesign(withNewSourceCode(value));
}
