import { describe, expect, test } from 'bun:test';
import { NO_FILTERS } from '../src/game/core/workshop-address';
import type { WorkshopCard, WorkshopPage, WorkshopQuery } from '../src/game/core/workshop-api';
import {
  effectiveTier,
  IDLE_LIST,
  listKey,
  listQueryOf,
  loadingMore,
  mayLoadMore,
  pageArrived,
  pageFailed,
  startList,
} from '../src/game/core/workshop-list';
import { parseRememberedTier, WORKSHOP_TIER_KEY } from '../src/game/core/workshop-memory';
import { WorkshopList } from '../src/game/services/workshop-list-loader';
import { WorkshopError, type WorkshopClient } from '../src/game/services/workshop-client';
import { rememberedTier, rememberTier } from '../src/game/services/workshop-memory';

// The logic of Browse and the publisher page that is not on screen: what filters ask the API for,
// how an endless list grows, what a late or failed answer does, and the tier a device remembers.

const card = (id: string): WorkshopCard => ({
  id,
  name: id,
  publisher: { id: 'p1', handle: 'ann' },
  version: 1,
  code: 'ST2.x',
  tier: 1,
  fromLevel: null,
  usableAsEnemy: true,
  usableByPlayer: false,
  uses: { total: 0, recent: 0 },
  createdAt: 1,
  updatedAt: 1,
});
const page = (ids: string[], over: Partial<WorkshopPage> = {}): WorkshopPage => ({
  page: 1,
  pageSize: 2,
  total: ids.length,
  hasMore: false,
  items: ids.map(card),
  ...over,
});

describe('what the filters ask the API for', () => {
  test("the tier is the address's, else the one remembered, else All", () => {
    expect(effectiveTier(3, 5)).toBe(3);
    expect(effectiveTier('all', 5)).toBe('all');
    expect(effectiveTier(null, 5)).toBe(5);
    expect(effectiveTier(null, 'all')).toBe('all');
    expect(effectiveTier(null, null)).toBe('all');
  });

  test('All is no tier, and every other filter is a part of the request', () => {
    expect(listQueryOf(NO_FILTERS, 'all')).toEqual({ sort: 'newest' });
    expect(listQueryOf({ tier: 2, type: 'both', q: 'foam', sort: 'most-used' }, 4, 'pub1')).toEqual(
      { tier: 4, type: 'both', q: 'foam', publisher: 'pub1', sort: 'most-used' },
    );
  });

  test('the key tells another request from the same one', () => {
    const base = listQueryOf(NO_FILTERS, 2);
    expect(listKey(base)).toBe(listKey({ ...base }));
    expect(listKey(base)).not.toBe(listKey({ ...base, tier: 3 }));
    expect(listKey(base)).not.toBe(listKey({ ...base, q: 'x' }));
    expect(listKey(base)).not.toBe(listKey({ ...base, sort: 'updated' }));
    // The page is not part of the request: the list grows over it.
    expect(listKey(base)).toBe(listKey({ ...base, page: 3 }));
  });
});

describe('how a list grows', () => {
  const query: WorkshopQuery = { tier: 1, sort: 'newest' };
  const key = listKey(query);

  test('a new request is empty and loading its first page', () => {
    const state = startList(query);
    expect(state).toMatchObject({ status: 'loading', cards: [], nextPage: 1, total: null });
    expect(mayLoadMore(state)).toBe(false);
  });

  test('pages add their cards in order, and the next page follows only while the server has more', () => {
    let state = startList(query);
    state = pageArrived(state, key, page(['a', 'b'], { hasMore: true, total: 3 }), 1);
    expect(state).toMatchObject({ status: 'ready', nextPage: 2, hasMore: true, total: 3 });
    expect(mayLoadMore(state)).toBe(true);
    state = pageArrived(loadingMore(state), key, page(['c'], { page: 2, total: 3 }), 2);
    expect(state.cards.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(state.hasMore).toBe(false);
    expect(mayLoadMore(state)).toBe(false);
  });

  test('a tank the list holds is not added again when the order moved between two calls', () => {
    let state = startList(query);
    state = pageArrived(state, key, page(['a', 'b'], { hasMore: true }), 1);
    state = pageArrived(loadingMore(state), key, page(['b', 'c'], { page: 2 }), 2);
    expect(state.cards.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });

  test('an empty page ends the list even when the server says there is more', () => {
    let state = startList(query);
    state = pageArrived(state, key, page([], { hasMore: true }), 1);
    expect(state.hasMore).toBe(false);
  });

  test('an answer for another request, another page, or a list that is not waiting changes nothing', () => {
    const waiting = startList(query);
    expect(pageArrived(waiting, 'other', page(['a']), 1)).toBe(waiting);
    expect(pageArrived(waiting, key, page(['a']), 2)).toBe(waiting);
    const ready = pageArrived(waiting, key, page(['a']), 1);
    // A second answer for the same page (a resend) is not added twice.
    expect(pageArrived(ready, key, page(['a']), 1)).toBe(ready);
    expect(pageFailed(ready, key)).toBe(ready);
    expect(pageFailed(waiting, 'other')).toBe(waiting);
    expect(IDLE_LIST.status).toBe('idle');
  });

  test('a failure keeps the cards, and asking again may try the same page', () => {
    let state = startList(query);
    state = pageArrived(state, key, page(['a', 'b'], { hasMore: true }), 1);
    state = pageFailed(loadingMore(state), key);
    expect(state).toMatchObject({ status: 'failed', nextPage: 2, hasMore: true });
    expect(state.cards).toHaveLength(2);
    expect(mayLoadMore(state)).toBe(true);
  });
});

/** A client that answers when the test says so. */
function fakeClient() {
  const calls: { query: WorkshopQuery; answer: (page: WorkshopPage | Error) => void }[] = [];
  const client: WorkshopClient = {
    list: (query) =>
      new Promise<WorkshopPage>((resolve, reject) =>
        calls.push({ query, answer: (v) => (v instanceof Error ? reject(v) : resolve(v)) }),
      ),
    publisher: () => Promise.reject(new Error('not used')),
    tank: () => Promise.reject(new Error('not used')),
    exists: () => Promise.reject(new Error('not used')),
    packs: () => Promise.reject(new Error('not used')),
    pack: () => Promise.reject(new Error('not used')),
  };
  return { client, calls };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the loader', () => {
  test('makes no call until a page shows a list, then asks for page one', async () => {
    const { client, calls } = fakeClient();
    const list = new WorkshopList(client);
    expect(calls).toHaveLength(0);
    list.show({ tier: 2, sort: 'newest' });
    expect(calls.map((c) => c.query)).toEqual([{ tier: 2, sort: 'newest', page: 1 }]);
    calls[0]!.answer(page(['a', 'b'], { hasMore: true }));
    await tick();
    expect(list.state).toMatchObject({ status: 'ready', hasMore: true });
  });

  test('asks for the next page only when told, and never two at once', async () => {
    const { client, calls } = fakeClient();
    const list = new WorkshopList(client);
    list.show({ sort: 'newest' });
    list.more(); // still loading page one: no call
    expect(calls).toHaveLength(1);
    calls[0]!.answer(page(['a', 'b'], { hasMore: true }));
    await tick();
    list.more();
    list.more();
    expect(calls.map((c) => c.query.page)).toEqual([1, 2]);
    calls[1]!.answer(page(['c'], { page: 2 }));
    await tick();
    expect(list.state.cards.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    list.more(); // no more: no call
    expect(calls).toHaveLength(2);
  });

  test('the same request again changes nothing, another one starts over', async () => {
    const { client, calls } = fakeClient();
    const list = new WorkshopList(client);
    list.show({ tier: 1, sort: 'newest' });
    list.show({ tier: 1, sort: 'newest' });
    expect(calls).toHaveLength(1);
    list.show({ tier: 2, sort: 'newest' });
    expect(calls).toHaveLength(2);
    expect(list.state).toMatchObject({ status: 'loading', cards: [] });
  });

  test('the answer for a request that was replaced is dropped, in or out of order', async () => {
    const { client, calls } = fakeClient();
    const list = new WorkshopList(client);
    list.show({ tier: 1, sort: 'newest' });
    list.show({ tier: 2, sort: 'newest' });
    calls[1]!.answer(page(['two']));
    await tick();
    calls[0]!.answer(page(['one']));
    await tick();
    expect(list.state.cards.map((c) => c.id)).toEqual(['two']);
    // An old failure does not spoil the list that is shown.
    const second = fakeClient();
    const other = new WorkshopList(second.client);
    other.show({ tier: 1, sort: 'newest' });
    other.show({ tier: 2, sort: 'newest' });
    second.calls[0]!.answer(new WorkshopError('unreachable', 'x'));
    await tick();
    expect(other.state.status).toBe('loading');
    expect(other.failure).toBeNull();
  });

  test('an old failure of a request shown again does not fail the call that is waiting', async () => {
    const { client, calls } = fakeClient();
    const list = new WorkshopList(client);
    list.show({ tier: 1, sort: 'newest' }); // call 0
    list.show({ tier: 2, sort: 'newest' }); // call 1
    list.show({ tier: 1, sort: 'newest' }); // call 2: the first request again
    calls[0]!.answer(new WorkshopError('unreachable', 'x'));
    await tick();
    expect(list.state.status).toBe('loading');
    expect(list.failure).toBeNull();
    calls[2]!.answer(page(['one']));
    await tick();
    expect(list.state).toMatchObject({ status: 'ready' });
    expect(list.state.cards.map((c) => c.id)).toEqual(['one']);
  });

  test('a failure says why, keeps the cards, and asking again tries the same page', async () => {
    const { client, calls } = fakeClient();
    const list = new WorkshopList(client);
    list.show({ sort: 'newest' });
    calls[0]!.answer(page(['a'], { hasMore: true }));
    await tick();
    list.more();
    calls[1]!.answer(new WorkshopError('unreachable', 'down'));
    await tick();
    expect(list.state.status).toBe('failed');
    expect(list.failure).toBe('unreachable');
    expect(list.state.cards).toHaveLength(1);
    list.more();
    expect(calls.map((c) => c.query.page)).toEqual([1, 2, 2]);
    expect(list.failure).toBeNull();
  });

  test('a first page that failed is tried again by asking for more', async () => {
    const { client, calls } = fakeClient();
    const list = new WorkshopList(client);
    list.show({ sort: 'newest' });
    calls[0]!.answer(new WorkshopError('server', 'busy'));
    await tick();
    expect(list.state).toMatchObject({ status: 'failed', nextPage: 1, hasMore: false });
    // The page offers "try again": that is asking for more, and it asks for page one again.
    list.more();
    expect(calls.map((c) => c.query.page)).toEqual([1, 1]);
    calls[1]!.answer(page(['a']));
    await tick();
    expect(list.state).toMatchObject({ status: 'ready', nextPage: 2 });
    expect(list.state.cards.map((c) => c.id)).toEqual(['a']);
    // Showing the same request again does not start over, but showing nothing first does.
    list.show({ sort: 'newest' });
    expect(calls).toHaveLength(2);
    list.show(null);
    list.show({ sort: 'newest' });
    expect(calls).toHaveLength(3);
  });

  test('listeners hear every change and can stop listening', async () => {
    const { client, calls } = fakeClient();
    const list = new WorkshopList(client);
    let heard = 0;
    const stop = list.subscribe(() => heard++);
    list.show({ sort: 'newest' });
    calls[0]!.answer(page(['a']));
    await tick();
    expect(heard).toBe(2);
    stop();
    list.show(null);
    expect(heard).toBe(2);
  });
});

describe('the tier a device remembers', () => {
  const memory = (initial: string | null = null) => {
    let value = initial;
    return {
      getItem: (key: string) => (key === WORKSHOP_TIER_KEY ? value : null),
      setItem: (key: string, text: string) => {
        if (key === WORKSHOP_TIER_KEY) value = text;
      },
      get value() {
        return value;
      },
    };
  };

  test('a stored text is a tier from 1 to the top, or "all", and anything else is nothing', () => {
    expect(parseRememberedTier('all')).toBe('all');
    expect(parseRememberedTier('1')).toBe(1);
    expect(parseRememberedTier('6')).toBe(6);
    expect(parseRememberedTier('7')).toBe(7);
    expect(parseRememberedTier('8')).toBe(8);
    for (const bad of ['0', '9', '07', 'ALL', '', ' 3', '3.5', 'x', null, undefined])
      expect(parseRememberedTier(bad), String(bad)).toBeNull();
  });

  test('what was remembered is read back, and nothing remembered is null', () => {
    const store = memory();
    expect(rememberedTier(store)).toBeNull();
    rememberTier(4, store);
    expect(store.value).toBe('4');
    expect(rememberedTier(store)).toBe(4);
    rememberTier('all', store);
    expect(rememberedTier(store)).toBe('all');
  });

  test('a storage that is missing or refuses is not an error', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(rememberedTier(broken)).toBeNull();
    expect(() => rememberTier(2, broken)).not.toThrow();
    expect(rememberedTier(null)).toBeNull();
    expect(() => rememberTier(2, null)).not.toThrow();
  });
});
