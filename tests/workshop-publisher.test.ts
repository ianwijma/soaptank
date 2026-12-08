import { describe, expect, test } from 'bun:test';
import { reportOutcomeText } from '../src/game/services/workshop-report';
import {
  LOGIN_ENDED,
  MAX_HANDLE,
  handleOutcomeText,
  handleProblem,
  hideLabel,
  hideOutcomeText,
  ownPlace,
  publisherEmptyText,
  publisherLink,
  totalsText,
} from '../src/game/core/workshop-publisher';
import { parseWorkshopPlace } from '../src/game/core/workshop-address';
import {
  changeHandle,
  fetchMyAccount,
  fetchMyTanks,
  handleOutcomeOf,
  hideOutcomeOf,
  setTankHidden,
} from '../src/game/services/workshop-account';

// What a publisher's page says in words, and the calls a publisher's own page makes (they need a
// login, so they carry the cookie; they never throw).

describe('the words of the page', () => {
  test('the totals line (decision 108), with the singular for one', () => {
    expect(totalsText({ tanks: 7, uses: 51359 })).toBe('7 tanks · 51,359 uses in total');
    expect(totalsText({ tanks: 1, uses: 1 })).toBe('1 tank · 1 use in total');
    expect(totalsText({ tanks: 0, uses: 0 })).toBe('0 tanks · 0 uses in total');
  });

  test('the link of a page opens the same place', () => {
    const link = publisherLink('https://soaptank.example', 'ann-id', 'Ann the Brave');
    expect(link).toBe('https://soaptank.example/workshop/user/ann-id?name=Ann%20the%20Brave');
    const url = new URL(link);
    expect(parseWorkshopPlace(url.pathname, url.search)).toMatchObject({
      page: 'publisher',
      id: 'ann-id',
      name: 'Ann the Brave',
    });
    expect(publisherLink('https://x.example', 'ann-id', null)).toBe(
      'https://x.example/workshop/user/ann-id',
    );
  });

  test('a handle is checked on its face only: empty, or longer than 32 characters', () => {
    expect(handleProblem('')).toBe('Type a handle.');
    expect(handleProblem('   ')).toBe('Type a handle.');
    expect(handleProblem('a'.repeat(MAX_HANDLE))).toBeNull();
    expect(handleProblem('a'.repeat(MAX_HANDLE + 1))).toContain('32');
    // Characters are counted, not UTF-16 units: 32 emoji are 32.
    expect(handleProblem('🫧'.repeat(MAX_HANDLE))).toBeNull();
    expect(handleProblem('foamwright')).toBeNull();
  });

  test('every outcome has a sentence, and the server’s own words are shown as they came', () => {
    expect(handleOutcomeText({ status: 'invalid', message: 'No filtered words.' })).toBe(
      'No filtered words.',
    );
    for (const status of ['changed', 'taken', 'login', 'refused', 'failed'] as const)
      expect(
        handleOutcomeText(
          status === 'changed' ? { status, handle: 'x' } : ({ status } as { status: 'taken' }),
        ),
      ).not.toBe('');
    expect(hideOutcomeText({ status: 'done', hidden: true })).toBe('The tank is hidden.');
    expect(hideOutcomeText({ status: 'done', hidden: false })).toBe('The tank is shown again.');
    for (const status of ['login', 'refused', 'gone', 'failed'] as const)
      expect(hideOutcomeText({ status })).not.toBe('');
    expect(hideLabel(false, 'Pops')).toContain('Hide');
    expect(hideLabel(true, 'Pops')).toContain('Show');
  });

  test('a login that ended says where to log in again: the menu, since the workshop has no login', () => {
    expect(hideOutcomeText({ status: 'login' })).toBe(LOGIN_ENDED);
    expect(handleOutcomeText({ status: 'login' })).toBe(LOGIN_ENDED);
    expect(LOGIN_ENDED).toContain('main menu');
    expect(reportOutcomeText({ status: 'login' })).toBe(
      'Log in from the main menu to report a tank.',
    );
  });

  test('the header pill leads a player with a handle to their own page, one with none to the dialog', () => {
    expect(ownPlace({ id: 'acc-1', handle: 'ann' })).toMatchObject({
      page: 'publisher',
      id: 'acc-1',
      name: 'ann',
    });
    // Nothing published yet: there is no page (the server answers 404), so no place.
    expect(ownPlace({ id: 'acc-1', handle: null })).toBeNull();
    expect(ownPlace({ id: 'acc-1', handle: '' })).toBeNull();
  });

  test('the empty page says whose it is, and that filters are why', () => {
    expect(publisherEmptyText(true, false).body).toContain('Publish');
    expect(publisherEmptyText(false, false).body).toContain('no tanks');
    expect(publisherEmptyText(false, true).body).toContain('filters');
  });
});

// ---- The calls --------------------------------------------------------------------------------

const API = 'https://api.example';
interface Call {
  url: string;
  init: RequestInit;
}
function fakeFetch(status: number, body?: unknown) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { calls, options: { baseUrl: API, fetch: fetcher } };
}
const broken = {
  baseUrl: API,
  fetch: (() => Promise.reject(new TypeError('down'))) as unknown as typeof fetch,
};

describe('who the visitor is', () => {
  test('asks with the login cookie, and reads the account', async () => {
    const server = fakeFetch(200, { account: { id: 'ann-id', handle: 'ann', banned: false } });
    expect(await fetchMyAccount(server.options)).toEqual({
      id: 'ann-id',
      handle: 'ann',
      banned: false,
    });
    expect(server.calls[0].url).toBe(`${API}/me/account`);
    expect(server.calls[0].init.method).toBe('GET');
    expect(server.calls[0].init.credentials).toBe('include');
    expect(server.calls[0].init.referrerPolicy).toBe('no-referrer');
  });

  test('a banned account says so; nobody logged in, a bad answer or a down server is null', async () => {
    expect(
      (
        await fetchMyAccount(
          fakeFetch(200, { account: { id: 'a', handle: null, banned: true } }).options,
        )
      )?.banned,
    ).toBe(true);
    expect(await fetchMyAccount(fakeFetch(401, { error: 'login' }).options)).toBeNull();
    expect(await fetchMyAccount(fakeFetch(200, { account: {} }).options)).toBeNull();
    expect(await fetchMyAccount(fakeFetch(200, 'text').options)).toBeNull();
    expect(await fetchMyAccount(broken)).toBeNull();
    expect(await fetchMyAccount({ baseUrl: null })).toBeNull();
  });
});

describe('the own tanks', () => {
  test('lists them with which are hidden or removed, skipping rows that are not tanks', async () => {
    const server = fakeFetch(200, {
      tanks: [
        { id: 't1', name: 'One', hidden: true, removed: false },
        { id: 't2', name: 'Two', hidden: false, removed: true },
        { nonsense: true },
      ],
    });
    expect(await fetchMyTanks(server.options)).toEqual([
      { id: 't1', name: 'One', hidden: true, removed: false },
      { id: 't2', name: 'Two', hidden: false, removed: true },
    ]);
    expect(server.calls[0].url).toBe(`${API}/me/tanks`);
    expect(await fetchMyTanks(fakeFetch(401, {}).options)).toBeNull();
    expect(await fetchMyTanks(fakeFetch(200, { tanks: 1 }).options)).toBeNull();
  });

  test('hiding sends only { hidden } to the tank’s own address, with the cookie', async () => {
    const server = fakeFetch(200, { id: 't1', hidden: true });
    expect(await setTankHidden('t1', true, server.options)).toEqual({
      status: 'done',
      hidden: true,
    });
    expect(server.calls[0].url).toBe(`${API}/me/tanks/t1`);
    expect(server.calls[0].init.method).toBe('PATCH');
    expect(server.calls[0].init.credentials).toBe('include');
    expect(JSON.parse(String(server.calls[0].init.body))).toEqual({ hidden: true });
    expect(await setTankHidden('t1', false, broken)).toEqual({ status: 'failed' });
  });

  test('what the statuses of hiding mean', () => {
    expect(hideOutcomeOf(200, false)).toEqual({ status: 'done', hidden: false });
    expect(hideOutcomeOf(401, true)).toEqual({ status: 'login' });
    expect(hideOutcomeOf(403, true)).toEqual({ status: 'refused' });
    expect(hideOutcomeOf(404, true)).toEqual({ status: 'gone' });
    expect(hideOutcomeOf(500, true)).toEqual({ status: 'failed' });
  });
});

describe('the handle', () => {
  test('is changed with a PUT of { handle } and the cookie', async () => {
    const server = fakeFetch(200, { handle: 'Ann the Brave' });
    expect(await changeHandle('Ann the Brave', server.options)).toEqual({
      status: 'changed',
      handle: 'Ann the Brave',
    });
    expect(server.calls[0].url).toBe(`${API}/me/handle`);
    expect(server.calls[0].init.method).toBe('PUT');
    expect(server.calls[0].init.credentials).toBe('include');
    expect(JSON.parse(String(server.calls[0].init.body))).toEqual({ handle: 'Ann the Brave' });
    expect(await changeHandle('x', broken)).toEqual({ status: 'failed' });
  });

  test('what the answers mean: taken, refused words with the server’s message, no login, banned', () => {
    expect(handleOutcomeOf(409, { error: 'handle_taken' }, 'x')).toEqual({ status: 'taken' });
    expect(handleOutcomeOf(400, { error: 'handle_taken' }, 'x')).toEqual({ status: 'taken' });
    expect(handleOutcomeOf(400, { error: 'bad_value', message: 'Too long.' }, 'x')).toEqual({
      status: 'invalid',
      message: 'Too long.',
    });
    expect(handleOutcomeOf(401, null, 'x')).toEqual({ status: 'login' });
    expect(handleOutcomeOf(403, { error: 'banned' }, 'x')).toEqual({ status: 'refused' });
    expect(handleOutcomeOf(500, null, 'x')).toEqual({ status: 'failed' });
    // An answer with no handle in it still means the handle asked for was set.
    expect(handleOutcomeOf(200, {}, 'x')).toEqual({ status: 'changed', handle: 'x' });
  });
});
