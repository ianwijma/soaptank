import { describe, expect, test } from 'bun:test';
import {
  BUILTIN_AUTHOR,
  BUILTIN_GROUPS,
  builtInCardOf,
  builtInsOf,
  inTier,
  libraryCardOf,
  NO_FIGURE,
} from '../src/game/core/library-card';
import { ownKey, subscribedKey, type LibraryEntry } from '../src/game/core/library-order';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import { AVATARS, ENEMIES } from '../src/game/data/catalog';
import { withRoles } from '../src/game/services/tank-code-build';
import { subscriptionDesign } from '../src/game/services/workshop-library';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const BOTH = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const ENEMY = encodeBuildCode({ enemy: true, player: false, parts: [part(1003), part(2001, 500)] });
const held = (over: Partial<Subscription> = {}): Subscription => ({
  id: 'abc',
  version: 6,
  code: BOTH,
  name: 'Rubber Duck',
  handle: 'bubblesmith',
  latestVersion: 6,
  seenVersion: 6,
  uses: 12100,
  ...over,
});
const subscribed = (subscription: Subscription): LibraryEntry => ({
  kind: 'subscribed',
  key: subscribedKey(subscription.id),
  subscription,
});
const own = (tank = AVATARS[1]): LibraryEntry => ({ kind: 'own', key: ownKey(tank.id), tank });

describe('the card of a subscribed tank', () => {
  const entry = subscribed(held());
  const shown = libraryCardOf(entry, subscriptionDesign(held()), []);

  test('says what the Browse card says: name, publisher, tier, version, uses overall', () => {
    expect(shown.subscribed).toBe(true);
    expect(shown.facts.name).toBe('Rubber Duck');
    expect(shown.facts.publisher).toBe('bubblesmith');
    expect(shown.facts.tierLabel).toMatch(/^Tier \d$/);
    expect(shown.facts.version).toBe('v6');
    expect(shown.facts.usesTotal).toBe('12.1k');
  });

  test('names the publisher’s id when the subscription kept it, none when it did not (decision 119)', () => {
    expect(shown.card.publisher).toEqual({ id: null, handle: 'bubblesmith' });
    const kept = held({ publisherId: 'pub-bubble' });
    expect(libraryCardOf(subscribed(kept), subscriptionDesign(kept), []).card.publisher).toEqual({
      id: 'pub-bubble',
      handle: 'bubblesmith',
    });
    // A tank of the player's own has no publisher page.
    expect(libraryCardOf(own(), AVATARS[1], []).card.publisher.id).toBeNull();
  });

  test('leaves the last 30 days out altogether, which a subscription does not keep (decision 203)', () => {
    expect(shown.facts.usesRecent).toBeNull();
    // The overall figure it does hold stays.
    expect(shown.facts.usesTotal).toBe('12.1k');
  });

  test('carries the roles its code marks: both, enemy only', () => {
    expect(shown.facts.roles).toEqual(['Player', 'Enemy']);
    const enemy = libraryCardOf(
      subscribed(held({ code: ENEMY })),
      subscriptionDesign(held({ code: ENEMY })),
      [],
    );
    expect(enemy.facts.roles).toEqual(['Enemy']);
    expect(enemy.facts.fromLevel).toBeNull();
  });

  test('a tank that cannot be read still has a card to unsubscribe from', () => {
    const odd = libraryCardOf(subscribed(held({ code: 'ST2.AAAA' })), null, []);
    expect(odd.facts.name).toBe('Rubber Duck');
    expect(odd.facts.version).toBe('v6');
    expect(odd.facts.roles).toEqual([]);
    expect(odd.facts.tierLabel).toBe(NO_FIGURE);
  });
});

describe('the card of an own tank', () => {
  test('says "by you", has no overall figure, leaves the last 30 days out (decision 203), and no version mark when never published', () => {
    const shown = libraryCardOf(own(), AVATARS[1], []);
    expect(shown.subscribed).toBe(false);
    expect(shown.facts.publisher).toBe('you');
    expect(shown.facts.version).toBe('');
    expect(shown.facts.usesTotal).toBe(NO_FIGURE);
    expect(shown.facts.usesRecent).toBeNull();
  });

  test('a published tank has the version it published', () => {
    const tank = AVATARS[1];
    const shown = libraryCardOf(own(tank), tank, [{ id: 'w1', localId: tank.id, version: 3 }]);
    expect(shown.facts.version).toBe('v3');
    // A link of another tank is not this tank's.
    const other = libraryCardOf(own(tank), tank, [{ id: 'w2', localId: 'L99', version: 8 }]);
    expect(other.facts.version).toBe('');
  });

  test('an avatar is a player tank with a level to start at, an enemy tank is an enemy with none', () => {
    const avatar = libraryCardOf(own(AVATARS[1]), AVATARS[1], []);
    expect(avatar.facts.roles).toEqual(['Player']);
    expect(avatar.facts.fromLevel).toMatch(/^from level \d+$/);
    const enemy = libraryCardOf(own(ENEMIES[0]), ENEMIES[0], []);
    expect(enemy.facts.roles).toEqual(['Enemy']);
    expect(enemy.facts.fromLevel).toBeNull();
  });

  test('a tank marked for both roles says both, as a subscribed card does (decision 183)', () => {
    const both = withRoles(AVATARS[1], { enemy: true, player: true });
    expect(both.avatar).toBe(true);
    const shown = libraryCardOf(own(both), both, []);
    expect(shown.facts.roles).toEqual(['Player', 'Enemy']);
    // It is also an upgrade choice, so it still has the level it starts at.
    expect(shown.facts.fromLevel).toMatch(/^from level \d+$/);
    expect(shown.card.usableByPlayer).toBe(true);
    expect(shown.card.usableAsEnemy).toBe(true);
    // The same marks on a subscribed card read the same.
    const sub = held({ code: both.sourceCode! });
    expect(libraryCardOf(subscribed(sub), subscriptionDesign(sub), []).facts.roles).toEqual(
      shown.facts.roles,
    );
  });

  test('a tank marked for one role says that role, and so does one changed since it was saved', () => {
    const player = withRoles(AVATARS[1], { enemy: false, player: true });
    expect(libraryCardOf(own(player), player, []).facts.roles).toEqual(['Player']);
    const enemy = withRoles(ENEMIES[0], { enemy: true, player: false });
    expect(libraryCardOf(own(enemy), enemy, []).facts.roles).toEqual(['Enemy']);
    // A code whose parts are no longer the tank's is not its code: the design's one role stands.
    const both = withRoles(AVATARS[1], { enemy: true, player: true });
    const moved = { ...both, parts: both.parts.slice(1) };
    expect(libraryCardOf(own(moved), moved, []).facts.roles).toEqual(['Player']);
  });
});

describe('the remix mark and the cards of the Remix picker', () => {
  test('an own tank with a mark carries it on its card; one without carries none', () => {
    const mark = { kind: 'builtin', id: AVATARS[0].id } as const;
    expect(libraryCardOf(own({ ...AVATARS[1], remixOf: mark }), AVATARS[1], []).remixOf).toEqual(
      mark,
    );
    expect('remixOf' in libraryCardOf(own(AVATARS[1]), AVATARS[1], [])).toBe(false);
  });

  test('the groups hold the whole catalog: 39 players, 49 enemies, 2 bosses', () => {
    expect(BUILTIN_GROUPS.map((group) => builtInsOf(group).length)).toEqual([39, 49, 2]);
  });

  test('a built-in card is by Soap Tank, has no version, and sorts by its tier', () => {
    const shown = builtInCardOf(AVATARS[1]);
    expect(shown.facts.publisher).toBe(BUILTIN_AUTHOR);
    expect(shown.facts.version).toBe('');
    expect(shown.facts.name).toBe(AVATARS[1].name);
    expect(inTier(shown, shown.facts.tier)).toBe(true);
    expect(inTier(shown, shown.facts.tier === 6 ? 5 : shown.facts.tier + 1)).toBe(false);
  });

  test('a boss is marked Boss, an enemy Enemy', () => {
    expect(builtInCardOf(builtInsOf('boss')[0]).facts.roles).toEqual(['Boss']);
    expect(builtInCardOf(builtInsOf('enemy')[0]).facts.roles).toEqual(['Enemy']);
  });
});

describe('the tier row of My tanks', () => {
  test('"All" shows every card, a number only the cards of that tier', () => {
    const shown = libraryCardOf(own(AVATARS[1]), AVATARS[1], []);
    const tier = shown.facts.tier;
    expect(inTier(shown, 'all')).toBe(true);
    expect(inTier(shown, tier)).toBe(true);
    expect(inTier(shown, tier === 6 ? 5 : tier + 1)).toBe(false);
  });

  test('a subscribed tank is sorted by the tier of its own code', () => {
    const shown = libraryCardOf(subscribed(held()), subscriptionDesign(held()), []);
    expect(inTier(shown, shown.facts.tier)).toBe(true);
    expect(inTier(shown, shown.facts.tier === 6 ? 5 : shown.facts.tier + 1)).toBe(false);
  });
});
