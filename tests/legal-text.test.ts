import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  LEGAL_PAGES,
  PLACEHOLDER_MARK,
  PUBLISHER_STATEMENT,
  TERMS_VERSION,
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

test('the terms are not a placeholder; the privacy text still is', () => {
  expect(LEGAL_PAGES.terms.placeholder).toBe(false);
  expect(LEGAL_PAGES.privacy.placeholder).toBe(true);
  expect(wordsOf(LEGAL_PAGES.terms.sections)).not.toMatch(/placeholder/i);
});

test('the terms carry their version and say they had no legal review (decisions 91, 95)', () => {
  expect(TERMS_VERSION).toBe('1');
  expect(TERMS_VERSION).toMatch(/^[0-9A-Za-z.-]{1,32}$/);
  expect(LEGAL_PAGES.terms.versionLine).toBe('version 1');
  expect(LEGAL_PAGES.terms.note).toBe('This text has had no legal review.');
  expect(LEGAL_PAGES.privacy.versionLine).toBeNull();
  expect(LEGAL_PAGES.privacy.note).toBeNull();
});

test('the publisher statement says that publishing is not permanent and what a ban stops', () => {
  const text = wordsOf([PUBLISHER_STATEMENT]);
  expect(PUBLISHER_STATEMENT.heading).toBe('What you agree to when you publish');
  expect(text).toContain('You can hide a published tank, unless you are banned.');
  // A hidden tank stays in weekly packs (decision 227); a removed one stays with subscribers (199).
  expect(text).toContain('it can still appear in weekly packs');
  expect(text).toContain('players who subscribed keep the copy they already have');
  expect(text).not.toContain('reached only by its link');
  expect(text).not.toContain('are dropped');
  expect(text).toContain('Publishing is not permanent.');
  expect(text).not.toContain('cannot be undone');
  expect(text).toContain('stops publishing and reporting');
  expect(text).toContain('Discord server');
  expect(text).toContain('without any warranty');
  expect(text).toContain('"Remix of" your tank');
});

test('the terms page carries the publisher statement', () => {
  expect(LEGAL_PAGES.terms.sections).toContain(PUBLISHER_STATEMENT);
});

test('the publish dialog renders the same statement object as the terms page', () => {
  const dialog = readFileSync('src/components/publish-dialog.tsx', 'utf8');
  expect(dialog).toContain("import { PUBLISHER_STATEMENT } from './legal-text'");
  expect(dialog).toContain('PUBLISHER_STATEMENT.heading');
  expect(dialog).toContain('PUBLISHER_STATEMENT.blocks');
  expect(dialog).not.toMatch(/Placeholder terms/);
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

test('the privacy placeholder makes no promise the plan does not make', () => {
  // No contact details, company names, dates or legal wording: none is decided yet.
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(text).not.toMatch(/@|https?:|\b20\d\d\b|\bLtd\b|\bB\.?V\.?\b|\bwarrant|\bliab/i);
});

test('the terms name one daily limit per account, no limit per tank (decisions 174, 225)', () => {
  const text = wordsOf(LEGAL_PAGES.terms.sections);
  expect(text).toContain('First publishes and new versions count together.');
  expect(text).not.toContain('per tank per day');
});

test('the terms name no contact, company, link or date (decision 94: minimal terms)', () => {
  const text = wordsOf(LEGAL_PAGES.terms.sections);
  expect(text).not.toMatch(/@|https?:|\b20\d\d\b|\bLtd\b|\bB\.?V\.?\b|\bliab|\blicen[sc]e/i);
});
