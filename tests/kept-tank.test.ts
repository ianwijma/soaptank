import { describe, expect, test } from 'bun:test';
import {
  KEPT_PUBLISH_REASON,
  keptMarkOf,
  keptNotice,
  keptPublishBlock,
  withKeptMark,
} from '../src/game/core/kept-tank';
import { libraryCardOf } from '../src/game/core/library-card';
import { ownKey, type LibraryEntry } from '../src/game/core/library-order';
import { defaultProfile, validateDesign } from '../src/game/core/profile-validation';
import { codeIdentity, partsIdentity } from '../src/game/core/published';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { Profile, TankDesign } from '../src/game/core/types';
import { copyAccountTank } from '../src/game/services/account-library';
import { saveCreatedTank } from '../src/game/services/profile';
import { withRoles } from '../src/game/services/tank-code-build';
import { copySubscription, subscriptionDesign } from '../src/game/services/workshop-library';
import { keepRemovedProfile } from '../src/game/services/workshop-removed';

/**
 * A tank kept from a removed workshop tank (decisions 208, 209 and 210): its maker stays its author
 * as plain text, the player is told once in the game's notice style, and Publish waits until the
 * build is another build.
 */

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });
const sub = (id: string, name = id, handle: string | null = 'bubblesmith'): Subscription => ({
  id,
  version: 1,
  code: CODE,
  name,
  handle,
  latestVersion: 1,
  seenVersion: 1,
  uses: 0,
});
const base = (subscriptions: Subscription[]): Profile => ({
  ...defaultProfile(),
  id: 'p1',
  name: 'Ann',
  nextTankId: 7,
  subscriptions,
});
/** The own tank a removed subscription becomes. */
const kept = (handle: string | null = 'bubblesmith'): TankDesign =>
  keepRemovedProfile(base([sub('a', 'Pops', handle)]), [{ id: 'a' }]).kept[0]!;

describe('the mark a removed tank is kept with (decisions 208, 210)', () => {
  test('the maker stays the author and the build it was kept with is on the tank', () => {
    const tank = kept();
    expect(tank.author).toBe('bubblesmith');
    expect(tank.keptFrom).toEqual({ maker: 'bubblesmith', build: codeIdentity(CODE)! });
    expect(tank.keptFrom!.build).toBe(partsIdentity(tank)!);
  });

  test('the mark is in the profile the conversion makes, not only in the answer', () => {
    const done = keepRemovedProfile(base([sub('a', 'Pops')]), [{ id: 'a' }]);
    expect(done.profile.tanks[0]!.keptFrom).toEqual(done.kept[0]!.keptFrom);
  });

  test('the publisher of a deleted account is the maker "deleted user", still plain text', () => {
    expect(kept(null).keptFrom!.maker).toBe('deleted user');
    expect(kept(null).author).toBe('deleted user');
  });

  test('a copy the player makes by choice (Copy to library) carries no mark: it is theirs', () => {
    const copy = copySubscription(base([sub('a')]), sub('a'), 1);
    expect(copy.status).toBe('copied');
    expect(copy.status === 'copied' && 'keptFrom' in copy.tank).toBe(false);
  });

  test('a tank the player held already (same name and build) gets no mark: it never was the removed one', () => {
    const own = { ...subscriptionDesign(sub('a', 'Pops'))!, id: 'L3', name: 'Pops' };
    const done = keepRemovedProfile({ ...base([sub('a', 'Pops')]), tanks: [own] }, [{ id: 'a' }]);
    expect(done.kept).toEqual([]);
    expect(done.profile.tanks).toEqual([own]);
    expect('keptFrom' in done.profile.tanks[0]!).toBe(false);
  });

  test('the maker is never empty and never longer than the account keeps, so a stored mark stays valid', () => {
    const blank = withKeptMark({ ...kept(), author: '  ' });
    expect(blank.keptFrom!.maker).toBe('deleted user');
    const long = withKeptMark({ ...kept(), author: 'x'.repeat(300) });
    expect(long.keptFrom!.maker).toHaveLength(100);
    expect(validateDesign(blank)).toBe(true);
    expect(validateDesign(long)).toBe(true);
  });

  test('a tank with parts that make no build has no mark', () => {
    expect(keptMarkOf({ ...kept(), parts: [] })).toBeUndefined();
    const bare = { ...kept(), parts: [] } as TankDesign;
    expect(withKeptMark(bare)).toBe(bare);
  });

  test('it stays on the tank when the editor saves it: the save is a new library tank with the mark', () => {
    const tank = kept();
    const saved = saveCreatedTank(base([]), { ...tank, name: 'Renamed' }, 5);
    expect(saved.tank.keptFrom).toEqual(tank.keptFrom);
    expect(saved.tank.author).toBe('bubblesmith');
  });

  test('a stored tank with the mark is valid, one with a broken mark is not', () => {
    const tank = kept();
    expect(validateDesign(tank)).toBe(true);
    expect(validateDesign({ ...tank, keptFrom: undefined })).toBe(true);
    for (const bad of [
      null,
      'x',
      {},
      { maker: '', build: tank.keptFrom!.build },
      { maker: 'a', build: 'nope' },
      { maker: 'a', build: tank.keptFrom!.build.toUpperCase() },
      { maker: 5, build: tank.keptFrom!.build },
    ])
      expect(validateDesign({ ...tank, keptFrom: bad }), JSON.stringify(bad)).toBe(false);
  });
});

describe('the author of a kept tank (decision 208)', () => {
  const own = (tank: TankDesign): LibraryEntry => ({ kind: 'own', key: ownKey(tank.id), tank });

  test('the library card says "by <maker>" as plain text, with no page to open', () => {
    const shown = libraryCardOf(own(kept()), kept(), []);
    expect(shown.facts.publisher).toBe('bubblesmith');
    // No publisher id: the card has no link to a page.
    expect(shown.card.publisher).toEqual({ id: null, handle: null });
  });

  test('another own tank still says "you"', () => {
    const plain = { ...kept(), keptFrom: undefined, author: 'Ann' };
    expect(libraryCardOf(own(plain), plain, []).facts.publisher).toBe('you');
  });

  test('"Copy to this device" of a kept tank in the account keeps the maker, not the player', () => {
    const tank = kept();
    const held = { id: 'r1', name: 'Pops', code: CODE, createdAt: 1, kept: tank.keptFrom };
    const done = copyAccountTank(base([]), held, 2);
    expect(done.status).toBe('copied');
    if (done.status !== 'copied') return;
    expect(done.tank.author).toBe('bubblesmith');
    expect(done.tank.keptFrom).toEqual(tank.keptFrom);
  });

  test('an account tank with no mark is the player’s own, by the player’s name', () => {
    const done = copyAccountTank(base([]), { id: 'r1', name: 'Pops', code: CODE, createdAt: 1 }, 2);
    expect(done.status === 'copied' && done.tank.author).toBe('Ann');
    expect(done.status === 'copied' && 'keptFrom' in done.tank).toBe(false);
  });
});

describe('Publish waits for another build (decision 210)', () => {
  test('the build as it was kept: Publish is withheld, with a short reason', () => {
    expect(keptPublishBlock(kept())).toBe(KEPT_PUBLISH_REASON);
    expect(KEPT_PUBLISH_REASON.length).toBeLessThan(100);
  });

  test('a rename is no change of the build', () => {
    expect(keptPublishBlock({ ...kept(), name: 'Another name' })).toBe(KEPT_PUBLISH_REASON);
  });

  test('a change of the roles alone is no change of the build', () => {
    const tank = kept();
    for (const roles of [
      { enemy: true, player: false },
      { enemy: false, player: true },
      { enemy: true, player: true },
    ])
      expect(keptPublishBlock(withRoles(tank, roles)), JSON.stringify(roles)).toBe(
        KEPT_PUBLISH_REASON,
      );
  });

  test('a changed build is a new tank: Publish is offered', () => {
    const tank = kept();
    const moved = tank.parts.map((p, at) => (at === 1 ? { ...p, x: p.x + 20 } : p));
    expect(keptPublishBlock({ ...tank, parts: moved })).toBeNull();
    expect(keptPublishBlock({ ...tank, parts: tank.parts.slice(0, 1) })).toBeNull();
  });

  test('changing the build and changing it back withholds Publish again', () => {
    const tank = kept();
    const moved = tank.parts.map((p, at) => (at === 1 ? { ...p, x: p.x + 20 } : p));
    expect(keptPublishBlock({ ...tank, parts: moved })).toBeNull();
    expect(keptPublishBlock({ ...tank, parts: tank.parts })).toBe(KEPT_PUBLISH_REASON);
  });

  test('a tank with no mark is never held back, and neither is one whose build cannot be told', () => {
    expect(keptPublishBlock({ ...kept(), keptFrom: undefined })).toBeNull();
    expect(keptPublishBlock({ ...kept(), parts: [] })).toBeNull();
  });
});

describe('the one-time note (decision 209)', () => {
  test('one tank is named, in the game’s notice style', () => {
    expect(keptNotice(['Pops'])).toBe(
      'Pops was removed from the workshop. It stays in your library as your own tank.',
    );
  });

  test('several tanks are one note that counts them and names the first three', () => {
    expect(keptNotice(['A', 'B'])).toBe(
      '2 tanks were removed from the workshop. They stay in your library as your own tanks: A, B.',
    );
    expect(keptNotice(['A', 'B', 'C', 'D', 'E'])).toBe(
      '5 tanks were removed from the workshop. They stay in your library as your own tanks: A, B, C and 2 more.',
    );
  });

  test('no tank, no note', () => {
    expect(keptNotice([])).toBe('');
  });

  test('it is told for the tanks the conversion made, not for one that was already there', () => {
    const profile = base([sub('a', 'Pops'), sub('b', 'Quack')]);
    const first = keepRemovedProfile(profile, [{ id: 'a' }, { id: 'b' }]);
    expect(keptNotice(first.kept.map((tank) => tank.name))).toContain('2 tanks were removed');
    // Looked at again (the next start): nothing is made, so nothing is told.
    const again = keepRemovedProfile(first.profile, [{ id: 'a' }, { id: 'b' }]);
    expect(keptNotice(again.kept.map((tank) => tank.name))).toBe('');
  });
});
