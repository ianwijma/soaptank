import { expect, test } from 'bun:test';
import {
  dateText,
  olderVersionText,
  PLAY_REPLACE,
  remixLineOfOwn,
  remixLineOfWorkshop,
  tankActions,
  tankLink,
  tankOwnership,
  versionRows,
} from '../src/game/core/workshop-tank-page';
import { AVATARS } from '../src/game/data/catalog';
import { reportOutcome, reportOutcomeText, reportTank } from '../src/game/services/workshop-report';

// What a workshop tank's page decides in words, and the one call that needs a login.

test('the remix line of a Workshop card or page: built-in plain, Workshop linked unless removed', () => {
  const builtin = { kind: 'builtin', id: AVATARS[0].id } as const;
  expect(remixLineOfWorkshop(builtin)).toEqual({ text: `Remix of ${AVATARS[0].name}`, link: null });
  expect(remixLineOfWorkshop({ kind: 'workshop', id: 'abc', version: 3, name: 'Duck' })).toEqual({
    text: 'Remix of Duck',
    link: { id: 'abc', version: 3 },
  });
  expect(
    remixLineOfWorkshop({ kind: 'workshop', id: 'abc', version: 3, name: 'Duck', removed: true }),
  ).toEqual({ text: 'Remix of Duck', link: null });
  expect(remixLineOfWorkshop(undefined)).toBeNull();
});

test('the remix line of an own card links only once the original is reachable', () => {
  const mark = { kind: 'workshop', id: 'abc', version: 2, name: 'Duck' } as const;
  expect(remixLineOfOwn(mark, false)).toEqual({ text: 'Remix of Duck', link: null });
  expect(remixLineOfOwn(mark, true)?.link).toEqual({ id: 'abc', version: 2 });
  expect(remixLineOfOwn({ kind: 'builtin', id: AVATARS[0].id }, true)?.link).toBeNull();
  expect(remixLineOfOwn(undefined, true)).toBeNull();
});

const ids = (marks: { usableByPlayer: boolean; usableAsEnemy: boolean }, subscribed = false) =>
  tankActions(marks, subscribed).map((action) => action.id);

test('the actions follow the role marks (decisions 3b and 40)', () => {
  expect(ids({ usableByPlayer: true, usableAsEnemy: false })).toEqual([
    'subscribe',
    'copy',
    'edit',
    'try',
    'play',
    'share',
  ]);
  expect(ids({ usableByPlayer: false, usableAsEnemy: true })).toEqual([
    'subscribe',
    'copy',
    'edit',
    'fight',
    'share',
  ]);
  expect(ids({ usableByPlayer: true, usableAsEnemy: true })).toEqual([
    'subscribe',
    'copy',
    'edit',
    'try',
    'play',
    'fight',
    'share',
  ]);
});

test('Open in editor is offered for every tank, whatever its role marks, and says it is unsaved (decision 179)', () => {
  for (const marks of [
    { usableByPlayer: true, usableAsEnemy: false },
    { usableByPlayer: false, usableAsEnemy: true },
    { usableByPlayer: true, usableAsEnemy: true },
  ]) {
    for (const subscribed of [false, true]) {
      const edit = tankActions(marks, subscribed).find((action) => action.id === 'edit')!;
      expect(edit.label).toBe('Open in editor');
      expect(edit.hint).toContain('unsaved');
    }
  }
});

test('Play now needs the player mark, as Try it does, and says what it does (plan row G13)', () => {
  const marks = { usableByPlayer: true, usableAsEnemy: false };
  const play = tankActions(marks, false).find((action) => action.id === 'play')!;
  expect(play.label).toBe('Play now');
  expect(play.hint).toContain('starts a run');
  // A saved run is replaced only after the question, in the words of the menu's New game.
  expect(PLAY_REPLACE.title).toBe('Start a new game?');
  expect(PLAY_REPLACE.body).toContain('saved run will be replaced');
});

test('Subscribe turns into Subscribed once the tank is in the library (decision 101)', () => {
  const marks = { usableByPlayer: true, usableAsEnemy: true };
  expect(tankActions(marks, false)[0].label).toBe('Subscribe');
  expect(tankActions(marks, true)[0].label).toBe('Subscribed');
});

test('an own tank has no Subscribe but keeps Play now, which does not subscribe; an old self-subscription keeps Subscribed (decisions 178, 187)', () => {
  const marks = { usableByPlayer: true, usableAsEnemy: true };
  const fresh = tankActions(marks, false, true).map((action) => action.id);
  expect(fresh).not.toContain('subscribe');
  expect(fresh).toEqual(expect.arrayContaining(['copy', 'edit', 'try', 'play', 'fight', 'share']));
  const ownPlay = tankActions(marks, false, true).find((action) => action.id === 'play')!;
  expect(ownPlay.label).toBe('Play now');
  expect(ownPlay.hint).not.toContain('Subscribes');
  // Another's tank: Play now still subscribes.
  expect(tankActions(marks, false, false).find((a) => a.id === 'play')!.hint).toContain(
    'Subscribes',
  );
  // An own tank not usable by the player has no Play now.
  expect(
    tankActions({ usableByPlayer: false, usableAsEnemy: true }, false, true).map((a) => a.id),
  ).not.toContain('play');
  const held = tankActions(marks, true, true);
  expect(held[0].label).toBe('Subscribed');
  expect(held.map((action) => action.id)).toContain('play');
  // Not own: unchanged.
  expect(tankActions(marks, false, false)[0].label).toBe('Subscribe');
});

test('own tank: Subscribe waits for the account lookup, the local published link settles it when logged out', () => {
  const marks = { usableByPlayer: true, usableAsEnemy: true };
  // Pending: not own yet, and no Subscribe offered.
  expect(tankOwnership(null, false)).toEqual({ own: false, waiting: true });
  const waiting = tankActions(marks, false, false, true).map((a) => a.id);
  expect(waiting).not.toContain('subscribe');
  // Logged out or offline, someone else's tank: Subscribe stays.
  expect(tankOwnership(false, false)).toEqual({ own: false, waiting: false });
  expect(tankActions(marks, false, false, false)[0].label).toBe('Subscribe');
  // Logged out or offline, own tank by the local published link: no Subscribe, no waiting.
  expect(tankOwnership(false, true)).toEqual({ own: true, waiting: false });
  expect(tankOwnership(null, true)).toEqual({ own: true, waiting: false });
  expect(tankOwnership(true, false)).toEqual({ own: true, waiting: false });
});

test('a link to a tank has the plain address for the latest version and /version/<n> for another', () => {
  expect(tankLink('https://soaptank.example', 'abc', null)).toBe(
    'https://soaptank.example/workshop/tank/abc',
  );
  expect(tankLink('https://soaptank.example', 'abc', 2)).toBe(
    'https://soaptank.example/workshop/tank/abc/version/2',
  );
});

test('a date is the UTC day, written out', () => {
  expect(dateText(Date.UTC(2026, 10, 14, 23, 59))).toBe('14 Nov 2026');
  expect(dateText(Date.UTC(2027, 0, 1, 0, 0))).toBe('1 Jan 2027');
});

const summary = (version: number, changeNote: string | null) => ({
  version,
  changeNote,
  publishedAt: Date.UTC(2026, 10, version),
  tier: 2,
  usableAsEnemy: false,
  usableByPlayer: true,
});

test('versions are listed newest first, with their notes, and say which is shown and which latest', () => {
  const rows = versionRows([summary(1, null), summary(3, ' Fixed it '), summary(2, '   ')], 3, 2);
  expect(rows.map((row) => row.label)).toEqual(['v3', 'v2', 'v1']);
  expect(rows.map((row) => row.latest)).toEqual([true, false, false]);
  expect(rows.map((row) => row.shown)).toEqual([false, true, false]);
  expect(rows[0].note).toBe('Fixed it');
  // A missing or blank note says so, never an empty line.
  expect(rows[1].note).toBe('No change note');
  expect(rows[2].hasNote).toBe(false);
});

test('an older version says which is the latest', () => {
  expect(olderVersionText(3, 3)).toBeNull();
  expect(olderVersionText(1, 3)).toBe('You are looking at version 1. The latest is version 3.');
});

test('every status the report call can get is one outcome with a sentence', () => {
  expect(reportOutcome(201).status).toBe('sent');
  expect(reportOutcome(401).status).toBe('login');
  expect(reportOutcome(403).status).toBe('refused');
  expect(reportOutcome(404).status).toBe('gone');
  expect(reportOutcome(409).status).toBe('again');
  expect(reportOutcome(429).status).toBe('limit');
  expect(reportOutcome(500).status).toBe('failed');
  for (const status of [201, 401, 403, 404, 409, 429, 500])
    expect(reportOutcomeText(reportOutcome(status)).length).toBeGreaterThan(10);
});

test('a report is one POST with the login cookie, the tank, the reason and no text', async () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return new Response('{}', { status: 201 });
  }) as unknown as typeof fetch;
  const sent = await reportTank('abc', 2, 'spam_or_copy', {
    baseUrl: 'https://api.test',
    fetch: fake,
  });
  expect(sent.status).toBe('sent');
  expect(seen).toHaveLength(1);
  expect(seen[0].url).toBe('https://api.test/me/reports');
  expect(seen[0].init.method).toBe('POST');
  expect(seen[0].init.credentials).toBe('include');
  expect(JSON.parse(String(seen[0].init.body))).toEqual({
    tankId: 'abc',
    version: 2,
    reason: 'spam_or_copy',
  });
  // The latest version is left out of the body.
  await reportTank('abc', null, 'broken_or_unfair', { baseUrl: 'https://api.test', fetch: fake });
  expect(JSON.parse(String(seen[1].init.body))).toEqual({
    tankId: 'abc',
    reason: 'broken_or_unfair',
  });
});

test('a report that cannot be sent is a word, never a throw', async () => {
  const dead = (async () => {
    throw new TypeError('network');
  }) as unknown as typeof fetch;
  expect(
    (
      await reportTank('abc', null, 'spam_or_copy', {
        baseUrl: 'https://api.test',
        fetch: dead,
      })
    ).status,
  ).toBe('failed');
  // No workshop configured: no call is made at all.
  expect(
    (await reportTank('abc', null, 'spam_or_copy', { baseUrl: null, fetch: dead })).status,
  ).toBe('failed');
});
