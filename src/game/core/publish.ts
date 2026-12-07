/**
 * The rules of the publish flow that the game can check before it asks the server (plan G3,
 * decisions 40, 120 to 126, 137). The server decides everything again; these only save the player
 * a round trip for the plain cases (too long, empty, no role), and the word on a refusal is always
 * the server's own message. Pure.
 */

/** Decision 123: a tank name, a change note; decision 121: a handle. The server's limits. */
export const PUBLISH_NAME_MAX = 24;
export const PUBLISH_NOTE_MAX = 140;
export const PUBLISH_HANDLE_MAX = 32;

/** The two roles a published tank is marked for (decision 40). */
export interface PublishRoles {
  enemy: boolean;
  player: boolean;
}

/** Both ticked to begin with (decision 40). */
export const BOTH_ROLES: PublishRoles = { enemy: true, player: true };

/** Counts characters the way the server does: a letter that takes two code units is one. */
const count = (text: string) => Array.from(text).length;

/**
 * The text as it goes to the server: put in one form (`NFC`, or `NFKC` for a handle, as the server
 * does, so that a letter written in two pieces counts once), spaces folded and trimmed. The server
 * cleans it again.
 */
export const tidy = (text: string, form: 'NFC' | 'NFKC' = 'NFC') =>
  text.normalize(form).replace(/\s+/g, ' ').trim();

/** Why this role choice cannot be published, or null (decision 120: at least one). */
export function rolesProblem(roles: PublishRoles): string | null {
  return roles.enemy || roles.player
    ? null
    : 'Choose who can use this tank: as an enemy, as the player, or both.';
}

export function nameProblem(name: string): string | null {
  const text = tidy(name);
  if (text === '') return 'A published tank needs a name.';
  if (count(text) > PUBLISH_NAME_MAX)
    return `A tank name is at most ${PUBLISH_NAME_MAX} characters.`;
  return null;
}

export function noteProblem(note: string): string | null {
  return count(tidy(note)) > PUBLISH_NOTE_MAX
    ? `A change note is at most ${PUBLISH_NOTE_MAX} characters.`
    : null;
}

export function handleProblem(handle: string): string | null {
  const text = tidy(handle, 'NFKC');
  if (text === '') return 'Choose a handle.';
  if (count(text) > PUBLISH_HANDLE_MAX)
    return `A handle is at most ${PUBLISH_HANDLE_MAX} characters.`;
  return null;
}

/**
 * The name a tank is offered under: the library name, folded and cut to what a published name can
 * be. The player can change it in the flow.
 */
export function suggestedName(libraryName: string): string {
  return Array.from(tidy(libraryName)).slice(0, PUBLISH_NAME_MAX).join('').trim();
}

/** The steps of the flow: the handle only for the first publish, and only for a new tank. */
export type PublishStep = 'handle' | 'details' | 'confirm';

export function publishSteps(options: { needsHandle: boolean }): PublishStep[] {
  return options.needsHandle ? ['handle', 'details', 'confirm'] : ['details', 'confirm'];
}
