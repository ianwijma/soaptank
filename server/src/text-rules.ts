import { INVISIBLE, nameFilterHit } from './name-filter';

/**
 * The text a person types that the server keeps: a handle, a tank name, a change note (plan G,
 * "Publishing and versions"; docs/backend-security.md, section 5). Stored and returned as plain text;
 * the game shows it as text, never as HTML. Every check is on what the server stores, after the
 * text is put in one form (`NFC`, or `NFKC` for a handle; the ends trimmed): the answer is that form, so a caller stores
 * the value it is given back and never the raw input.
 */

/** The decided lengths, in characters as a person counts them (code points, not bytes). */
export const HANDLE_MAX = 32; // decision 121
export const TANK_NAME_MAX = 24; // decision 123
export const CHANGE_NOTE_MAX = 140; // decision 123

export type TextField = 'handle' | 'name' | 'changeNote';

export type TextCheck =
  { ok: true; value: string } | { ok: false; field: TextField; error: string; message: string };

const length = (text: string) => [...text].length;

/**
 * What no text may hold: control and format characters (a right-to-left override can make a name
 * read as another), private-use and unassigned code points, any space that is not a plain one
 * (a tab, a line break, a no-break space), two plain spaces in a row, and a long stack of
 * combining marks.
 */
function badCharacters(text: string): boolean {
  return (
    /[\p{C}]/u.test(text) ||
    /[^\S ]/u.test(text) ||
    / {2}/.test(text) ||
    /\p{M}{4,}/u.test(text) ||
    // Letters and marks that show as nothing (Hangul fillers, variation selectors, ...).
    new RegExp(INVISIBLE.source, 'u').test(text)
  );
}

/**
 * A handle takes letters, numbers, marks after them, spaces and `_ - . '`: it is how a person is
 * shown. It starts with a letter or a number, so a mark alone cannot make a blank-looking handle.
 */
const HANDLE_CHARACTERS = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} _.'-]*$/u;

/**
 * A handle that mixes the Latin script with Cyrillic or Greek letters is refused: it is how a
 * second "Bob" is made that looks like the first one and is a different row for the database
 * (the handle key folds case, `handle-key.ts`, but a Cyrillic "о" is not a Latin "o"). UNCONFIRMED
 * reading; a full confusables check
 * (a skeleton column, UTS #39) is not built.
 */
const mixesScripts = (text: string) =>
  /\p{Script=Latin}/u.test(text) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(text);

function clean(
  raw: unknown,
  field: TextField,
  form: 'NFC' | 'NFKC' = 'NFC',
): { text: string } | { refusal: TextCheck } {
  const refuse = (error: string, message: string): { refusal: TextCheck } => ({
    refusal: { ok: false, field, error, message },
  });
  if (typeof raw !== 'string') return refuse(`${field}_not_text`, 'This must be text.');
  // Very long input is refused before it is normalized: the work is bounded by the limits.
  if (raw.length > 4 * 140) return refuse(`${field}_too_long`, 'This text is too long.');
  return { text: raw.normalize(form).trim() };
}

/**
 * A handle (decision 121): 1 to 32 characters, spaces allowed, at least one letter or number. That
 * it is unique is the database's to say; the filter and the reserved names are here.
 */
export function checkHandle(raw: unknown): TextCheck {
  // `NFKC`: a full-width "Ｂｏｂ" is the handle "Bob", not another one that looks the same.
  const cleaned = clean(raw, 'handle', 'NFKC');
  if ('refusal' in cleaned) return cleaned.refusal;
  const { text } = cleaned;
  const fail = (error: string, message: string): TextCheck => ({
    ok: false,
    field: 'handle',
    error,
    message,
  });
  if (text === '') return fail('handle_empty', 'A handle needs at least one character.');
  if (length(text) > HANDLE_MAX)
    return fail('handle_too_long', `A handle is at most ${HANDLE_MAX} characters.`);
  if (badCharacters(text) || !HANDLE_CHARACTERS.test(text) || mixesScripts(text))
    return fail(
      'handle_characters',
      "A handle starts with a letter or a number and uses letters of one script, numbers, single spaces and _ - . ' only.",
    );
  if (nameFilterHit(text, 'handle')) return fail('handle_refused', 'This handle is not allowed.');
  return { ok: true, value: text };
}

/** A tank name (decision 123): 1 to 24 characters. It belongs to the tank and never changes. */
export function checkTankName(raw: unknown): TextCheck {
  const cleaned = clean(raw, 'name');
  if ('refusal' in cleaned) return cleaned.refusal;
  const { text } = cleaned;
  const fail = (error: string, message: string): TextCheck => ({
    ok: false,
    field: 'name',
    error,
    message,
  });
  if (text === '') return fail('name_empty', 'A tank needs a name.');
  if (length(text) > TANK_NAME_MAX)
    return fail('name_too_long', `A tank name is at most ${TANK_NAME_MAX} characters.`);
  if (badCharacters(text))
    return fail('name_characters', 'This name has a character that is not allowed.');
  if (nameFilterHit(text, 'tank')) return fail('name_refused', 'This name is not allowed.');
  return { ok: true, value: text };
}

/**
 * A change note (decision 123): up to 140 characters on one line. It is optional: left out, null or
 * empty is "no note", and the answer is `null`.
 */
export function checkChangeNote(raw: unknown): { ok: true; value: string | null } | TextCheck {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  const cleaned = clean(raw, 'changeNote');
  if ('refusal' in cleaned) return cleaned.refusal;
  const { text } = cleaned;
  if (text === '') return { ok: true, value: null };
  const fail = (error: string, message: string): TextCheck => ({
    ok: false,
    field: 'changeNote',
    error,
    message,
  });
  if (length(text) > CHANGE_NOTE_MAX)
    return fail('change_note_too_long', `A change note is at most ${CHANGE_NOTE_MAX} characters.`);
  if (badCharacters(text))
    return fail('change_note_characters', 'This note has a character that is not allowed.');
  // The name filter is for names and handles (decision 137). An offensive note is a report
  // ("Offensive name or note", decision 132), not a refusal.
  return { ok: true, value: text };
}
