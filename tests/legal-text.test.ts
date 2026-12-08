import { expect, test } from 'bun:test';
import {
  LEGAL_PAGES,
  PLACEHOLDER_MARK,
  PUBLISHER_STATEMENT,
  type LegalSection,
} from '../src/components/legal-text';

const wordsOf = (sections: readonly LegalSection[]) =>
  sections
    .flatMap((section) => [
      section.heading,
      ...section.blocks.flatMap((block) => ('text' in block ? [block.text] : block.points)),
    ])
    .join(' ');

test('the mark says the text is a placeholder', () => {
  expect(PLACEHOLDER_MARK).toBe('Placeholder, not final');
});

test('the publisher statement says that publishing is not permanent and what a ban stops', () => {
  const text = wordsOf([PUBLISHER_STATEMENT]);
  expect(text).toContain('A published tank can be hidden, so publishing is not permanent');
  expect(text).not.toContain('cannot be undone');
  expect(text).toContain('stops publishing and reporting');
  expect(text).toContain('Discord server');
});

test('the terms page carries the publisher statement', () => {
  expect(LEGAL_PAGES.terms.sections).toContain(PUBLISHER_STATEMENT);
});

test('the privacy page says what is stored and that an account can be deleted', () => {
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(text).toContain('Discord id');
  expect(text).toContain('delete your account');
  expect(text).toContain('"deleted user"');
  expect(text).toContain('tied to your account');
});

test('the privacy page says the Discord id of a banned, erased account is kept for the ban (decision 167)', () => {
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(text).toContain(
    'If your account has a ban on it when it is erased, your Discord id is kept',
  );
  expect(text).toContain('the ban still holds when you log in again');
  expect(text).toContain('No other erased account keeps its Discord id.');
  expect(text).not.toMatch(/keyed hash|one-way/);
});

test('the placeholder text makes no promise the plan does not make', () => {
  // No contact details, company names, dates or legal wording: none is decided yet.
  const text = wordsOf([...LEGAL_PAGES.terms.sections, ...LEGAL_PAGES.privacy.sections]);
  expect(text).not.toMatch(/@|https?:|\b20\d\d\b|\bLtd\b|\bB\.?V\.?\b|\bwarrant|\bliab/i);
});
