import { creatorSavePrerequisite } from '../core/creator-save';
import { firstBossBeatenForLevel, PLAYER_MAX_CLASS, PRE_BOSS_MAX_CLASS } from '../core/tiers';
import type { TankDesign } from '../core/types';
import { FIRST_BOSS_BADGE } from './hive-mother';
import { editorSaveCheck } from './editor-validation';

/**
 * What a save request answers: the saved tank, nothing (an empty submission), or a refusal with
 * the message to show (the World would not install the build). A refusal stores nothing.
 */
export type CreatorSaveResult =
  | TankDesign
  | { refused: string }
  /** Kept in the library for this session only: the device cannot store it (`MEMORY_ONLY_MESSAGE`). */
  | { memoryOnly: TankDesign }
  | undefined;

/**
 * The highest tier the editor outside a run builds (decision 54): tier 7 and 8 need the first boss
 * beaten (its badge, or a highest level above 6). A tank saved before that, with a tier above the
 * limit, is kept: it may still be edited up to its own tier, never past it.
 */
export function editorMaxTier(
  highestLevel: number,
  achievements: readonly string[],
  openedTier: number,
): number {
  const beaten = achievements.includes(FIRST_BOSS_BADGE) || firstBossBeatenForLevel(highestLevel);
  return Math.max(beaten ? PLAYER_MAX_CLASS : PRE_BOSS_MAX_CLASS, openedTier);
}

/** Shown when a save is asked of a build with nothing in it. */
export const EMPTY_CREATOR_SUBMISSION = 'You cannot submit tanks with nothing in them...Thanks!';

/** The entire incoming text event is rejected when any character is invalid. */
export function acceptsCreatorNameInput(text: string) {
  return !/[^a-zA-Z0-9 _\-']/.test(text);
}

/** beforeinput is not emitted for every browser/automation edit; validate just its inserted span. */
export function acceptsCreatorNameEdit(previous: string, next: string) {
  let start = 0,
    end = 0;
  while (start < previous.length && start < next.length && previous[start] === next[start]) start++;
  while (
    end < previous.length - start &&
    end < next.length - start &&
    previous[previous.length - end - 1] === next[next.length - end - 1]
  )
    end++;
  return acceptsCreatorNameInput(next.slice(start, next.length - end));
}

/** The longest tank name, as the old save window's name field allowed. */
export const EDITOR_NAME_MAX = 25;

/**
 * Shown when the device refuses the write of a Save (storage full or blocked, decision 230): the
 * tank is not saved and Save can be pressed again.
 */
export const SAVE_FAILED_MESSAGE = 'The tank could not be saved on this device. Try Save again.';

/**
 * Shown after a Save when the browser's storage cannot be used at all (the profile lives only in
 * memory, decision 230): the tank is in the library for this session and can be played and
 * published, but it is not on the device.
 */
export const MEMORY_ONLY_MESSAGE =
  'The tank is kept until this tab closes. It is not stored on this device.';

/** Shown when Save is pressed on a tank without a name. */
export const NAME_REQUIRED_MESSAGE = 'Give the tank a name to save it.';

/**
 * Whether a name being typed may stand: letters, digits, space, underscore, hyphen and apostrophe,
 * at most `EDITOR_NAME_MAX` of them (the characters the old creator's name field took). `previous`
 * is the text before the edit, so a paste is held to the same rule as a key.
 */
export function acceptsEditorName(previous: string, next: string): boolean {
  return next.length <= EDITOR_NAME_MAX && acceptsCreatorNameEdit(previous, next);
}

/**
 * The name a tank is stored under (decision 224): spaces at the start and the end are removed,
 * spaces inside stay. An empty result is the caller's to refuse (`editorSaveBlock`), as before.
 */
export function savedTankName(name: string): string {
  return name.trim();
}

/** The name a rename takes: trimmed, or null when nothing is left (the old name stays). */
export function renamedTank(text: string): string | null {
  const name = savedTankName(text);
  return name ? name : null;
}

/**
 * Why Save cannot be used now, in words for the player, or null when it can. The checks and words
 * of the old creator's save click (`creatorSavePrerequisite`), the new editor's own (decision 50: a
 * part past the edge blocks saving) and a name to save under. The build's own problems come first.
 * An edit in a run passes the `budget` of gun points it is allowed: the tier and the gun points
 * then have to fit the level too (`creatorSaveLimitError`, the words of the old creator).
 */
export function editorSaveBlock(
  design: Pick<TankDesign, 'name' | 'avatar' | 'parts'>,
  tier: number,
  maxTier: number,
  budget?: number,
): string | null {
  return (
    creatorSavePrerequisite(design as TankDesign, 'save') ??
    (editorSaveCheck(design.parts, tier, maxTier, budget).message || null) ??
    (savedTankName(design.name) ? null : NAME_REQUIRED_MESSAGE)
  );
}
