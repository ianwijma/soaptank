import { creatorSavePrerequisite } from '../core/creator-save';
import type { TankDesign } from '../core/types';
import { editorSaveCheck } from './editor-validation';

/**
 * What a save request answers: the saved tank, nothing (an empty submission), or a refusal with
 * the message to show (the World would not install the build). A refusal stores nothing.
 */
export type CreatorSaveResult = TankDesign | { refused: string } | undefined;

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
