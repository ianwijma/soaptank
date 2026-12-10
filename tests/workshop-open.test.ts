import { describe, expect, test } from 'bun:test';
import { defaultProfile, validateProfile } from '../src/game/core/profile-validation';
import {
  PUBLISHED_MAX,
  editedLink,
  ownPublished,
  recordPublished,
  validPublished,
} from '../src/game/core/published';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { TankDesign } from '../src/game/core/types';
import { continuesOwnTank, openWorkshopReference } from '../src/game/core/workshop-open';
import { STARTER } from '../src/game/data/catalog';

const own = (id: string): TankDesign => ({ ...STARTER, id, name: id });
const CODE = encodeBuildCode({
  enemy: true,
  player: false,
  parts: [{ type: 1003, x: 0, y: 0, rotation: 0, scale: 10000, twin: -1 }],
});
const sub = (id: string, version: number): Subscription => ({
  id,
  version,
  code: CODE,
  name: id,
  handle: null,
  latestVersion: version,
  seenVersion: version,
  uses: 0,
});

describe('published tanks', () => {
  const profile = { ...defaultProfile(), tanks: [own('L1'), own('L2')] };

  test('a publish is noted against the library tank, and the newer version replaces the older', () => {
    const first = recordPublished(profile, 'L1', 'pops', 1);
    expect(first.published).toEqual([{ id: 'pops', localId: 'L1', version: 1 }]);
    const second = recordPublished(first, 'L1', 'pops', 2);
    expect(second.published).toEqual([{ id: 'pops', localId: 'L1', version: 2 }]);
    // The workshop tank may now be kept in another library tank (an edit is saved as a new tank).
    const moved = recordPublished(second, 'L2', 'pops', 3);
    expect(moved.published).toEqual([{ id: 'pops', localId: 'L2', version: 3 }]);
    expect(profile.published).toEqual([]);
  });

  test('the name it was published under is kept with the link, and stays when none is given', () => {
    const first = recordPublished(profile, 'L1', 'pops', 1, 'Soapy');
    expect(first.published).toEqual([{ id: 'pops', localId: 'L1', version: 1, name: 'Soapy' }]);
    // A save re-points the link without a name: the one it has stays.
    const moved = recordPublished(first, 'L2', 'pops', 1);
    expect(moved.published).toEqual([{ id: 'pops', localId: 'L2', version: 1, name: 'Soapy' }]);
    // Never an older version than the one noted, and an empty or huge name is not kept.
    expect(recordPublished(moved, 'L2', 'pops', 1, '').published[0]!.name).toBe('Soapy');
    expect(recordPublished(first, 'L1', 'pops', 3).published[0]!.version).toBe(3);
    expect(
      recordPublished(recordPublished(first, 'L1', 'pops', 3), 'L1', 'pops', 2).published,
    ).toEqual([{ id: 'pops', localId: 'L1', version: 3, name: 'Soapy' }]);
    expect(validPublished(first.published, profile.tanks)).toEqual(first.published);
    expect(
      validPublished(
        [{ id: 'a', localId: 'L1', version: 1, name: 'x'.repeat(101) }],
        profile.tanks,
      ),
    ).toEqual([{ id: 'a', localId: 'L1', version: 1 }]);
  });

  test('a profile with all its links still notes a new publish, and lets go of the oldest', () => {
    const tanks = Array.from({ length: PUBLISHED_MAX + 1 }, (_, i) => own(`L${i}`));
    let full = { ...defaultProfile(), tanks };
    for (let i = 0; i < PUBLISHED_MAX; i++) full = recordPublished(full, `L${i}`, `t${i}`, 1);
    expect(full.published).toHaveLength(PUBLISHED_MAX);
    const next = recordPublished(full, `L${PUBLISHED_MAX}`, 'new', 1);
    expect(next.published).toHaveLength(PUBLISHED_MAX);
    expect(next.published.at(-1)!.id).toBe('new');
    expect(next.published.some((link) => link.id === 't0')).toBe(false);
  });

  test('the editor finds its link by the library tank it opened on, then by the workshop id it follows', () => {
    const linked = recordPublished(profile, 'L1', 'pops', 1);
    expect(editedLink(linked, { ownTank: 'L1' })).toEqual({
      id: 'pops',
      localId: 'L1',
      version: 1,
    });
    expect(editedLink(linked, { ownTank: 'L2' })).toBeUndefined();
    // A save wrote a new library tank and re-pointed the link: the editor still opened on L1.
    const saved = recordPublished(
      { ...linked, tanks: [...linked.tanks, own('L3')] },
      'L3',
      'pops',
      1,
    );
    expect(editedLink(saved, { ownTank: 'L1', publishedId: 'pops' })?.localId).toBe('L3');
    expect(editedLink(saved, { ownTank: 'L1' })).toBeUndefined();
    expect(editedLink(saved, { ownTank: 'L1', publishedId: 'other' })).toBeUndefined();
  });

  test('an editor opened on a tank from a code follows no link, whatever id the code carries (an old-format code keeps its id)', () => {
    // The player's own L1 is published; another player's code carries the id L1 as well.
    const linked = recordPublished(profile, 'L1', 'pops', 3, 'Pops', 'a'.repeat(32));
    const foreignId = 'L1';
    // The editor opened from the code names no own tank: the id of the tank it shows is not asked.
    expect(editedLink(linked, {})).toBeUndefined();
    expect(editedLink(linked, { publishedId: undefined })).toBeUndefined();
    // Opened on the own library tank (My tanks, the address of a library tank): the link, by its id.
    expect(editedLink(linked, { ownTank: foreignId })?.id).toBe('pops');
    // Following a workshop id it was opened on: that link, and only that one.
    expect(editedLink(linked, { publishedId: 'pops' })?.localId).toBe('L1');
    expect(editedLink(linked, { publishedId: 'someone-elses' })).toBeUndefined();
  });

  test('a link to a tank that is not in the library, a bad id or a bad version is refused', () => {
    expect(recordPublished(profile, 'missing', 'pops', 1)).toBe(profile);
    expect(recordPublished(profile, 'L1', 'bad id!', 1)).toBe(profile);
    expect(recordPublished(profile, 'L1', 'pops', 0)).toBe(profile);
    expect(recordPublished(profile, 'L1', 'pops', 1.5)).toBe(profile);
  });

  test('the link of an own tank is found only while its library tank is there', () => {
    const linked = recordPublished(profile, 'L1', 'pops', 4);
    expect(ownPublished(linked, 'pops')?.tank.id).toBe('L1');
    expect(ownPublished(linked, 'other')).toBeNull();
    expect(ownPublished({ ...linked, tanks: [own('L2')] }, 'pops')).toBeNull();
  });

  test('a stored list keeps well-formed links of tanks that are there, once each', () => {
    const tanks = [own('L1'), own('L2')];
    expect(
      validPublished(
        [
          { id: 'a', localId: 'L1', version: 2 },
          { id: 'a', localId: 'L2', version: 9 }, // the same workshop tank again
          { id: 'b', localId: 'L1', version: 1 }, // the same library tank again
          { id: 'c', localId: 'gone', version: 1 },
          { id: 'bad id', localId: 'L2', version: 1 },
          { id: 'd', localId: 'L2', version: 0 },
          { id: 'e', localId: 'L2', version: 'x' },
          null,
          'text',
        ],
        tanks,
      ),
    ).toEqual([{ id: 'a', localId: 'L1', version: 2 }]);
    expect(validPublished('x', tanks)).toEqual([]);
    expect(PUBLISHED_MAX).toBe(200);
  });

  test('a profile from before the field has none, and the field is kept for tanks still there', () => {
    expect(defaultProfile().published).toEqual([]);
    expect(validateProfile({ version: 10 }, 10).published).toEqual([]);
    const stored = {
      tanks: [own('L1')],
      published: [
        { id: 'a', localId: 'L1', version: 2 },
        { id: 'b', localId: 'deleted', version: 1 },
      ],
    };
    expect(validateProfile(stored, 10).published).toEqual([{ id: 'a', localId: 'L1', version: 2 }]);
  });
});

describe('what a workshop address opens', () => {
  const base = {
    ...defaultProfile(),
    tanks: [own('L1')],
    subscriptions: [sub('held', 2)],
    published: [{ id: 'mine', localId: 'L1', version: 3 }],
  };

  test('an own published tank opens as the working copy of the next version', () => {
    const opening = openWorkshopReference(base, { id: 'mine' });
    if (opening.kind !== 'own') throw new Error(opening.kind);
    expect(opening.tank.id).toBe('L1');
    expect(opening.nextVersion).toBe(4);
  });

  // Replaces "a version named on an own tank is a look at that version, so the workshop is asked"
  // (it pinned an unlinked copy and a note that the plan names only the address without a version;
  // the plan, section 4 and workstream E, names it: "With a version number, the next version starts
  // from that older version").
  test('an own tank opened with a version is the next version, started from that older version', () => {
    const opening = openWorkshopReference(base, { id: 'mine', version: 2 });
    if (opening.kind !== 'own-version') throw new Error(opening.kind);
    // The build is version 2's (asked of the workshop), the link is the published tank's, and the
    // next version is the one after the newest published (3), not after the one named.
    expect(opening.reference).toEqual({ id: 'mine', version: 2 });
    expect(opening.link).toEqual({ id: 'mine', localId: 'L1', version: 3 });
    expect(opening.nextVersion).toBe(4);
    // The newest version named is the same: still a copy of that build, linked.
    expect(openWorkshopReference(base, { id: 'mine', version: 3 }).kind).toBe('own-version');
  });

  test('a subscribed tank opens from the profile, at the version held, with no network', () => {
    const plain = openWorkshopReference(base, { id: 'held' });
    expect(plain.kind === 'subscribed' && plain.subscription.version).toBe(2);
    expect(openWorkshopReference(base, { id: 'held', version: 2 }).kind).toBe('subscribed');
  });

  test('another version than the one held, or a tank not held, is fetched', () => {
    expect(openWorkshopReference(base, { id: 'held', version: 1 })).toEqual({
      kind: 'fetch',
      reference: { id: 'held', version: 1 },
    });
    expect(openWorkshopReference(base, { id: 'elsewhere' })).toEqual({
      kind: 'fetch',
      reference: { id: 'elsewhere' },
    });
  });

  test('an own tank whose library tank is gone is no longer own', () => {
    expect(openWorkshopReference({ ...base, tanks: [] }, { id: 'mine' }).kind).toBe('fetch');
  });
});

describe('"Open in editor" on a tank page: the player’s own tank continues (decision 214)', () => {
  const profile = {
    ...defaultProfile(),
    tanks: [own('L1')],
    published: [{ id: 'mine', localId: 'L1', version: 3 }],
  };
  const page = (id: string, publisher: string | null) => ({ id, publisher: { id: publisher } });

  test('the logged-in account is the publisher and the device holds the tank it published', () => {
    expect(continuesOwnTank(profile, 'acc-1', page('mine', 'acc-1'))).toBe(true);
  });
  test('logged out, or as another account, the tank is someone else’s: an unlinked copy', () => {
    expect(continuesOwnTank(profile, null, page('mine', 'acc-1'))).toBe(false);
    expect(continuesOwnTank(profile, 'acc-2', page('mine', 'acc-1'))).toBe(false);
  });
  test('another player’s tank, or one whose publisher is gone, is never continued', () => {
    expect(continuesOwnTank(profile, 'acc-1', page('mine', 'acc-9'))).toBe(false);
    expect(continuesOwnTank(profile, 'acc-1', page('mine', null))).toBe(false);
    // Not published from this device (no link): there is no working copy to continue.
    expect(continuesOwnTank(profile, 'acc-1', page('elsewhere', 'acc-1'))).toBe(false);
  });
  test('a tank whose library tank is gone is not continued', () => {
    expect(continuesOwnTank({ ...profile, tanks: [] }, 'acc-1', page('mine', 'acc-1'))).toBe(false);
  });
  test('the rule that decides "own" opens the same way as the address does', () => {
    // The page asks for what the address `?tank=mine` asks for: the working copy, linked.
    expect(openWorkshopReference(profile, { id: 'mine' }).kind).toBe('own');
    expect(openWorkshopReference(profile, { id: 'mine', version: 2 }).kind).toBe('own-version');
  });
});
