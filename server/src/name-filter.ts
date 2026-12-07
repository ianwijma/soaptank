/**
 * The name filter (plan, workstream G, "Also needed"; decision 137): a tank name or a handle that
 * hits it is refused on the spot. Nothing is queued for moderators. One small shared module: the
 * publish routes, the handle routes and anything later that takes a name call `nameFilterHit`.
 *
 * How it reads a name, so that spacing, case and look-alike characters do not get around it:
 * 1. Letters are folded: accents and other marks are dropped, case is dropped (`NFKD`, lower case).
 * 2. Look-alike symbols are read as the letters they stand for (`$` as s, `0` as o, `1` as i, ...).
 * 3. What is left is split into words at anything that is not a letter, and a run of one repeated
 *    letter counts once ("fuuuck" is "fuck").
 *
 * A term of `BLOCKED_ANYWHERE` is refused when it appears anywhere in the name with the spaces
 * and marks taken out ("f u c k" and "xxfuckxx" are refused). A term of `BLOCKED_WORDS` is refused
 * only as a whole word, so a short term does not catch an honest name that happens to contain it
 * (the "Scunthorpe problem"). A reserved name is refused for a handle only, because a handle is
 * how a person is shown: nobody may pass for the owner, a moderator or a deleted account.
 *
 * UNCONFIRMED: the lists below are a starting set, picked by the work. The plan names the filter
 * and leaves its content open. Add terms by editing the lists; the tests use their own lists, so
 * a change to a list breaks no test.
 */

/** Distinctive terms that are refused wherever they appear. Lower case, letters only, no repeats. */
export const BLOCKED_ANYWHERE: readonly string[] = [
  'fuck',
  'cunt',
  'nigger',
  'faggot',
  'asshole',
  'bitch',
  'whore',
  'rapist',
  'hitler',
  'nazi',
  'kike',
  'chink',
  'pussy',
];

/** Terms that are refused only as a whole word. Same form as above. */
export const BLOCKED_WORDS: readonly string[] = [
  'shit',
  'dick',
  'cock',
  'slut',
  'rape',
  'nigga',
  'spic',
  'dyke',
  'retard',
  'kys',
  'penis',
  'vagina',
];

/**
 * Names nobody may take as a handle, compared with the spaces taken out: "Deleted user" is what the
 * workshop shows for an account that was deleted, and the others are roles.
 */
export const RESERVED_HANDLES: readonly string[] = [
  'owner',
  'admin',
  'administrator',
  'moderator',
  'mod',
  'staff',
  'system',
  'soaptank',
  'deleted',
  'deleteduser',
  'unknown',
];

/** Symbols and digits read as the letter they are used for. */
const LOOK_ALIKES: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
  '+': 't',
};

/** Letters of the name, as the filter reads them, split into words. */
function readWords(text: string): string[] {
  const folded = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[0134579@$!+]/g, (c) => LOOK_ALIKES[c] ?? c);
  return folded
    .split(/[^\p{L}]+/u)
    .filter((word) => word !== '')
    .map(collapseRepeats);
}

/** "fuuuck" is "fuck": a run of one letter counts once. */
const collapseRepeats = (word: string) => word.replace(/(\p{L})\1+/gu, '$1');

export interface FilterLists {
  anywhere: readonly string[];
  words: readonly string[];
  reserved: readonly string[];
}

export const DEFAULT_LISTS: FilterLists = {
  anywhere: BLOCKED_ANYWHERE,
  words: BLOCKED_WORDS,
  reserved: RESERVED_HANDLES,
};

/**
 * Whether a name hits the filter. `kind` says what the text is: a `handle` is also held against the
 * reserved names. `lists` is for tests; the program uses the defaults.
 */
export function nameFilterHit(
  text: string,
  kind: 'handle' | 'tank',
  lists: FilterLists = DEFAULT_LISTS,
): boolean {
  const words = readWords(text);
  const squashed = words.join('');
  // The terms are compared in the same collapsed form as the text.
  const anywhere = lists.anywhere.map(collapseRepeats);
  const whole = new Set(lists.words.map(collapseRepeats));
  if (anywhere.some((term) => squashed.includes(term))) return true;
  if (words.some((word) => whole.has(word))) return true;
  // Spaced out letters ("s h i t") are one word to a reader: the whole-word terms also match the
  // name with every separator taken out, but only when the whole name is that term.
  if (whole.has(squashed)) return true;
  if (kind === 'handle' && lists.reserved.map(collapseRepeats).includes(squashed)) return true;
  return false;
}
