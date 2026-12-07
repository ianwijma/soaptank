/**
 * The name filter (plan, workstream G, "Also needed"; decision 137): a tank name or a handle that
 * hits it is refused on the spot. Nothing is queued for moderators. One small shared module: the
 * publish routes, the handle routes and anything later that takes a name call `nameFilterHit`.
 *
 * How it reads a name, so that case, accents and look-alike characters do not get around it:
 * 1. Letters are folded: accents and other marks are dropped, invisible characters are dropped,
 *    case is dropped (`NFKD`, lower case).
 * 2. Look-alikes are read as the letters they stand for (`$` as s, `0` as o, a Cyrillic `а` as a).
 * 3. What is left is split into words at anything that is not a letter.
 *
 * A term is matched against each word of the name, and with the letters of a name that is spelled
 * out one letter at a time ("f u c k") joined. A letter may be repeated ("fuuuck") but a term's own
 * doubled letter must be there twice, so "Nigeria" is not "nigger". A term of `BLOCKED_ANYWHERE`
 * is refused when it is inside a word ("xxfuckxx"). A term of `BLOCKED_WORDS` is refused only as a
 * whole word, so a short term does not catch an honest name that happens to contain it (the
 * "Scunthorpe problem"). A reserved name is refused for a handle only, whatever the spacing,
 * because a handle is how a person is shown: nobody may pass for the owner, a moderator or a
 * deleted account.
 *
 * Not caught, on purpose: a term split by a separator inside a word ("fu-uck"), a digit used for
 * two different letters (`1` is read as i, not l), and look-alikes from scripts the small table
 * below does not cover. The filter is a starting guard, and a report is the way to the rest.
 *
 * UNCONFIRMED: the lists below are a starting set, picked by the work. The plan names the filter
 * and leaves its content open. Add terms by editing the lists; the tests use their own lists, so
 * a change to a list breaks no test.
 */

/** Distinctive terms that are refused inside a word. Lower case, letters only. */
export const BLOCKED_ANYWHERE: readonly string[] = [
  'fuck',
  'cunt',
  'nigger',
  'faggot',
  'asshole',
  'bitch',
  'whore',
  'hitler',
  'pussy',
];

/** Terms that are refused only as a whole word. Same form as above. */
export const BLOCKED_WORDS: readonly string[] = [
  'shit',
  'dick',
  'cock',
  'slut',
  'rape',
  'rapist',
  'nazi',
  'kike',
  'chink',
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

/** Symbols, digits and look-alike letters of other scripts, read as the Latin letter. */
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
  // Cyrillic and Greek letters that look like Latin ones.
  а: 'a',
  в: 'b',
  е: 'e',
  к: 'k',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  с: 'c',
  т: 't',
  у: 'y',
  х: 'x',
  і: 'i',
  ј: 'j',
  ѕ: 's',
  ο: 'o',
  ν: 'v',
  υ: 'u',
  ρ: 'p',
  ı: 'i',
  ł: 'l',
};

/**
 * Characters that show as nothing or as a blank but are letters or marks to Unicode: Hangul and
 * other fillers, the joiner that glues marks, variation selectors, Khmer and Mongolian vowels
 * that have no look. They are dropped before the name is read, so they cannot split a term.
 */
export const INVISIBLE = /[ᅟᅠㅤﾠ͏឴឵᠋-᠏︀-️\u{e0100}-\u{e01ef}]/gu;

/** The words of a name, as the filter reads them. */
function readWords(text: string): string[] {
  const folded = text
    .normalize('NFKD')
    .replace(INVISIBLE, '')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\p{L}\p{N}@$!+]/gu, (c) => LOOK_ALIKES[c] ?? c);
  return folded.split(/[^\p{L}]+/u).filter((word) => word !== '');
}

/**
 * A term as a pattern: each letter may be repeated ("fuuuck"), but a letter the term itself
 * doubles must appear at least twice ("nigger" is not "niger"). A letter that is not a-z is kept
 * as it is.
 */
const patternOf = (term: string, whole: boolean) => {
  const parts = [...term.toLowerCase().matchAll(/(.)\1*/gu)].map(
    (run) => `${run[1]!.replace(/[^a-z]/g, '\\$&')}{${run[0].length},}`,
  );
  return new RegExp(`${whole ? '^' : ''}${parts.join('')}${whole ? '$' : ''}`, 'u');
};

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
  // A name spelled out one letter at a time ("f u c k") is one word to a reader.
  const spelled = words.length > 1 && words.every((word) => [...word].length === 1);
  const candidates = spelled ? [...words, words.join('')] : words;
  const anywhere = lists.anywhere.map((term) => patternOf(term, false));
  const whole = lists.words.map((term) => patternOf(term, true));
  if (candidates.some((word) => anywhere.some((pattern) => pattern.test(word)))) return true;
  if (candidates.some((word) => whole.some((pattern) => pattern.test(word)))) return true;
  if (kind === 'handle') {
    // The whole name with the spaces taken out: "M o d e r a t o r" is the reserved name.
    const squashed = words.join('');
    const reserved = lists.reserved.map((name) => patternOf(name.replace(/\s+/g, ''), true));
    if (reserved.some((pattern) => pattern.test(squashed))) return true;
  }
  return false;
}
