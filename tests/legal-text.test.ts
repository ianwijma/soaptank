import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  LEGAL_PAGES,
  PLACEHOLDER_MARK,
  PRIVACY_CONTACT,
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

test('neither the terms nor the privacy text is a placeholder', () => {
  expect(LEGAL_PAGES.terms.placeholder).toBe(false);
  expect(LEGAL_PAGES.privacy.placeholder).toBe(false);
  expect(wordsOf(LEGAL_PAGES.terms.sections)).not.toMatch(/placeholder/i);
  expect(wordsOf(LEGAL_PAGES.privacy.sections)).not.toMatch(/placeholder/i);
});

test('the terms carry their version and say they had no legal review (decisions 91, 95)', () => {
  expect(TERMS_VERSION).toBe('1');
  expect(TERMS_VERSION).toMatch(/^[0-9A-Za-z.-]{1,32}$/);
  expect(LEGAL_PAGES.terms.versionLine).toBe('version 1');
  expect(LEGAL_PAGES.terms.note).toBe('This text has had no legal review.');
});

test('the privacy page says it had no legal review and has no version line (decision 91)', () => {
  expect(LEGAL_PAGES.privacy.versionLine).toBeNull();
  expect(LEGAL_PAGES.privacy.note).toBe('This text has had no legal review.');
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

test('the privacy text makes no promise the plan does not make', () => {
  // The one recorded contact is the Discord server (decisions 90, 102). Beyond it: no other link,
  // no email address, company name, date or legal wording: none is decided.
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(PRIVACY_CONTACT).toBe('https://discord.gg/TVqJdFJNE9');
  expect(text.split(PRIVACY_CONTACT)).toHaveLength(2);
  const rest = text.replace(PRIVACY_CONTACT, '');
  expect(rest).not.toMatch(/@|https?:|\b20\d\d\b|\bLtd\b|\bB\.?V\.?\b|\bwarrant|\bliab/i);
  expect(rest).not.toMatch(/legal basis|legitimate interest|\bconsent\b|\bGDPR\b|\bAVG\b/i);
});

test('the privacy text names the Discord server for every request, and no email (decisions 90, 102)', () => {
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(text).toContain(`Contact us through the Soap Tank Discord server: ${PRIVACY_CONTACT}.`);
  expect(text).toContain('There is no email address.');
  expect(text).toContain(
    'quote it in the Discord server to have your report and its files deleted',
  );
});

test('the privacy text names GitHub, Discord and Cloudflare and what each does (decisions 93, 105)', () => {
  const services = LEGAL_PAGES.privacy.sections.find(
    (section) => section.heading === 'Services that handle your data',
  );
  const text = wordsOf(services ? [services] : []);
  expect(text).toContain('GitHub stores feedback reports in a private repository.');
  expect(text).toContain('Discord handles the login.');
  expect(text).toContain('Turnstile');
  expect(text).toContain('through a tunnel');
  expect(text).toContain('Cloudflare handles requests under its own privacy policy and retention.');
  expect(text).toContain('We keep no Cloudflare logs ourselves.');
});

test('the privacy text states the request log and backups as recorded (decisions 103, 104)', () => {
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(text).toContain('This log is not kept centrally.');
  expect(text).toContain("server container's own rotating log and is stored nowhere else");
  expect(text).toContain('No IP address, browser details or Discord id.');
  // Decision 198: the tank id of a subscribe or unsubscribe, and that erasure does not reach it.
  expect(text).toContain(
    "When you subscribe to or unsubscribe from a tank, that address holds the tank's id.",
  );
  expect(text).toContain('Erasure does not reach this log: its lines go only as the log rotates.');
  expect(text).toContain('The database is backed up once a night. 14 backups are kept');
  expect(text).toContain('Nothing is copied off-site.');
  // No size or period is configured for the request log's rotation: none may be named.
  const log = text.slice(
    text.indexOf('For each request'),
    text.indexOf('The database is backed up'),
  );
  expect(log).not.toMatch(/\d/);
});

test('the privacy text says what feedback sends and keeps (decisions 86, 89, 108, 113, 120)', () => {
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(text).toContain('a picture of the game, your save and the run in progress');
  expect(text).toContain('details about the game and your device (browser, screen, settings)');
  expect(text).toContain(
    'We do not ask for your name or email, and there is no field for contact details.',
  );
  expect(text).toContain('the game version and the category');
  // Decision 125: no fixed deletion time, the old codes go when a later report comes in.
  expect(text).toContain(
    'Codes older than 24 hours are deleted when a later report gets through this limit. It never stores the address itself.',
  );
  expect(text).toContain('the server passes the address on to Cloudflare Turnstile');
  expect(text).not.toMatch(/at most 24 hours|dropped after a day|invisible check/);
  expect(text).toContain('a check that usually stays invisible');
});

test('the privacy text names the graphics chip and says error text is sent as it is (decisions 133, 280)', () => {
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(text).toContain(
    'The error texts are sent as they are, so they can hold web addresses, file names or something private.',
  );
  expect(text).toContain(
    'A report about loading or a crash also holds the name of your graphics chip, what the game was doing just before, and technical details of the fault.',
  );
  expect(text).toContain(
    'In a report about loading or a crash you can see all details before you send it. Nothing is sent until you press Send.',
  );
});

test('the privacy text says what use counting keeps and for how long (decision 125)', () => {
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(text).toContain(
    'For up to 8 days it also keeps the run id with the tank, its version and whether it came in a pack',
  );
  expect(text).toContain('counts older than a day are deleted when the next use report arrives');
});

test('the privacy text names the cookies and what the login stores', () => {
  const text = wordsOf(LEGAL_PAGES.privacy.sections);
  expect(text).toContain("Soap Tank's server sets two cookies");
  expect(text).toContain('one that lasts 10 minutes while you log in');
  expect(text).toContain('A login lasts 30 days after you last used it.');
  expect(text).toContain(
    'Soap Tank asks Discord only who you are: no email address and no servers.',
  );
  expect(text).toContain(
    'The server does not store it, except in those tank names if you keep them.',
  );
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
