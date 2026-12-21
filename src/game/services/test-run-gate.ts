/**
 * The one gate of the photoreal test's "nothing is saved" rule (docs/photoreal-test-spec.md): what
 * a run itself writes to the profile or reports to the workshop goes through here, and is dropped
 * while the switch is on. Settings and changes the player makes on purpose outside a run are not
 * runs and do not pass through it.
 */
import { recordLevelReached, recordProgression } from '../core/profile-validation';
import type { Profile } from '../core/types';
import type { World } from '../simulation/world';
import type { UseReporter } from './use-reports';

export type ProfileUpdate = (update: (p: Profile) => Profile) => void;

/** A profile writer that does nothing while the test is on. */
export function gatedProfileUpdate(testing: boolean, update: ProfileUpdate): ProfileUpdate {
  return (change) => {
    if (!testing) update(change);
  };
}

/** What the shell does with the profile when an in-run Save adopts its library entry. */
export interface AdoptSinks {
  /** Writes the whole profile to the device; false when the browser refused. */
  persist: (next: Profile) => boolean;
  /** Puts the profile in memory for the sync step that runs before the next render. */
  setLatest: (next: Profile) => void;
  /** The change of the save onto the live profile (no write). */
  apply: (next: Profile) => void;
}

/**
 * The adopt step of an in-run Save (library entry and id counter into the profile). A test run
 * keeps its edits local: nothing is written, nothing reaches the real library or counter. Returns
 * true when the device refused the write, so the save must stop.
 */
export function adoptInRunSave(
  testing: boolean,
  next: Profile,
  memoryOnly: boolean,
  sinks: AdoptSinks,
): boolean {
  if (testing) return false;
  if (!sinks.persist(next) && !memoryOnly) return true;
  sinks.setLatest(next);
  sinks.apply(next);
  return false;
}

type Reports = Pick<UseReporter, 'startRun' | 'endRun' | 'addUses'>;

/** The workshop use reports of a run, which go nowhere while the test is on. */
export function gatedUses(testing: boolean, reporter: () => Reports): Reports {
  return {
    startRun: (...args) => {
      if (!testing) reporter().startRun(...args);
    },
    endRun: (...args) => {
      if (!testing) reporter().endRun(...args);
    },
    addUses: (...args) => {
      if (!testing) reporter().addUses(...args);
    },
  };
}

/**
 * Connects a run's callbacks to the profile: the secondary-weapon help latch, the highest level,
 * the achievements, and the level reached when an upgrade menu opens. A test run connects none of
 * them. `triedOut`: a run started from the editor, whose levels do not enter the profile.
 */
export function linkRunToProfile(
  world: World,
  update: ProfileUpdate,
  triedOut: boolean,
): { levelReached(): void } {
  if (world.testRun) return { levelReached() {} };
  world.onSecondaryHelp = () => update((p) => ({ ...p, secondaryHelpSeen: true }));
  world.onProgression = (history) => {
    if (!triedOut) update((p) => recordProgression(p, history));
  };
  world.onAchievement = (name) =>
    update((p) => ({ ...p, achievements: [...new Set([...p.achievements, name])] }));
  return {
    // A level counts once it is reached, not once its tank is chosen: a reload while the choices
    // are open must still show it.
    levelReached: () => update((p) => recordLevelReached(p, world.progression.level)),
  };
}
