import { expect, test } from 'bun:test';
import {
  addressOf,
  addressText,
  entryScreen,
  parseAddress,
  parseAddressTank,
  parseLocalTank,
  popAction,
  workshopReferenceOfKey,
  workshopTankKey,
  type FrameScreen,
} from '../src/game/core/app-frame';

test('each screen has the address the plan gives it; the menu and a run share one', () => {
  expect(addressOf('menu')).toBe('/');
  expect(addressOf('game')).toBe('/');
  expect(addressOf('creator')).toBe('/editor');
  expect(addressOf('library')).toBe('/library');
  expect(addressOf('arena')).toBe('/arena');
});

test('paths map to addresses, a trailing slash included, and unknown paths to none', () => {
  expect(parseAddress('/')).toBe('/');
  expect(parseAddress('/editor')).toBe('/editor');
  expect(parseAddress('/editor/')).toBe('/editor');
  expect(parseAddress('/library')).toBe('/library');
  expect(parseAddress('/arena')).toBe('/arena');
  expect(parseAddress('/arena/')).toBe('/arena');
  expect(parseAddress('/library/x')).toBeNull();
  expect(parseAddress('/workshops')).toBeNull();
  // Nothing an object happens to have is an address.
  expect(parseAddress('constructor')).toBeNull();
});

test('a hash or a query on the address never changes the area', () => {
  expect(parseAddress('/editor#a')).toBe('/editor');
  expect(parseAddress('/library?x=1#y')).toBe('/library');
  expect(parseAddress('/#a')).toBe('/');
  expect(parseAddress('/arena?x=1')).toBe('/arena');
});

test('a loaded page opens the area its path names, the menu for anything else', () => {
  expect(entryScreen('/')).toBe('menu');
  expect(entryScreen('/editor')).toBe('creator');
  expect(entryScreen('/library')).toBe('library');
  expect(entryScreen('/arena')).toBe('arena');
  expect(entryScreen('/somewhere-else')).toBe('menu');
});

test('the arena opens from the menu and My tanks, and is left for wherever the address says', () => {
  expect(popAction('menu', null, '/arena')).toBe('open-arena');
  expect(popAction('library', null, '/arena')).toBe('open-arena');
  expect(popAction('arena', null, '/arena')).toBe('none');
  expect(popAction('arena', null, '/')).toBe('open-menu');
  expect(popAction('arena', null, '/library')).toBe('open-library');
  expect(popAction('arena', null, '/editor')).toBe('open-editor');
  expect(popAction('game', null, '/arena')).toBe('refuse');
});

test('Back and Forward from the menu open the area, from a run they change nothing', () => {
  expect(popAction('menu', null, '/editor')).toBe('open-editor');
  expect(popAction('menu', null, '/library')).toBe('open-library');
  expect(popAction('menu', null, '/')).toBe('none');
  expect(popAction('game', null, '/')).toBe('none');
  expect(popAction('game', null, '/editor')).toBe('refuse');
  expect(popAction('game', null, '/library')).toBe('refuse');
});

test('a run started from the editor goes back to it by the editor address, and by no other', () => {
  expect(popAction('game', null, '/editor', true)).toBe('open-editor');
  // Every other address, and the run's own, is as for any run.
  expect(popAction('game', null, '/', true)).toBe('none');
  expect(popAction('game', null, '/library', true)).toBe('refuse');
  expect(popAction('game', null, '/arena', true)).toBe('refuse');
  expect(popAction('game', null, '/workshop', true)).toBe('refuse');
  expect(popAction('game', null, null, true)).toBe('refuse');
  // A run that was not started from the editor keeps refusing it.
  expect(popAction('game', null, '/editor', false)).toBe('refuse');
  expect(popAction('game', null, '/editor')).toBe('refuse');
  // The flag means nothing off a run.
  expect(popAction('menu', null, '/editor', true)).toBe('open-editor');
  expect(popAction('library', null, '/', true)).toBe('open-menu');
});

test('Back from My tanks is the Back button; /editor from it is a new tank', () => {
  expect(popAction('library', null, '/')).toBe('open-menu');
  expect(popAction('library', null, '/library')).toBe('none');
  // `/editor` with nothing else means a new tank (plan, section 4), as from the menu.
  expect(popAction('library', null, '/editor')).toBe('open-editor');
});

test('the editor leaves only toward where it came from', () => {
  const cases: [FrameScreen, FrameScreen, string][] = [
    ['creator', 'menu', '/'],
    ['creator', 'game', '/'],
    ['creator', 'library', '/library'],
  ];
  // Back asks the way the exit button does (its dialog); it never leaves by itself.
  for (const [current, returnTo, address] of cases)
    expect(popAction(current, returnTo, parseAddress(address))).toBe('request-exit');
  expect(popAction('creator', 'library', '/')).toBe('refuse');
  expect(popAction('creator', 'game', '/library')).toBe('refuse');
  expect(popAction('creator', 'menu', '/editor')).toBe('none');
});

test('`?tank=local:<id>` names a library tank; nothing else in the query does', () => {
  expect(parseLocalTank('?tank=local:L10000001')).toBe('L10000001');
  expect(parseLocalTank('?layout=new&tank=local:A10000057')).toBe('A10000057');
  expect(parseLocalTank('?tank=local:C0123456789ab')).toBe('C0123456789ab');
  expect(parseLocalTank('')).toBeNull();
  expect(parseLocalTank('?layout=new')).toBeNull();
  // The workshop's spellings (a published tank, a version) name no tank of the library.
  expect(parseLocalTank('?tank=abc123')).toBeNull();
  expect(parseLocalTank('?tank=abc123&version=2')).toBeNull();
  // A link with a wrong id still names one: the library will not find it, and the frame says so.
  expect(parseLocalTank('?tank=local:')).toBeNull();
  expect(parseLocalTank('?tank=local:no%20such')).toBe('no such');
});

test('the address written for a screen names its tank on the editor and the arena only', () => {
  expect(addressText('/editor', 'L1')).toBe('/editor?tank=local:L1');
  expect(addressText('/arena', 'L1')).toBe('/arena?tank=local:L1');
  expect(addressText('/editor')).toBe('/editor');
  expect(addressText('/library', 'L1')).toBe('/library');
  expect(addressText('/', 'L1')).toBe('/');
  // The address that is written reads back as the same tank.
  const written = addressText('/arena', 'L1');
  expect(parseLocalTank(written.slice(written.indexOf('?')))).toBe('L1');
  // An imported file chooses its tank's id: whatever it holds reads back as the same id.
  for (const id of ['A+B', 'a b', 'a&b=c', 'x#y', '100%', 'é/ü?']) {
    const text = addressText('/editor', id);
    expect(parseLocalTank(text.slice(text.indexOf('?')))).toBe(id);
  }
});

test('the editor address names only the tank, with no layout switch', () => {
  expect(addressText('/editor')).toBe('/editor');
  expect(addressText('/editor', 'L1')).toBe('/editor?tank=local:L1');
  expect(addressText('/arena', 'L1')).toBe('/arena?tank=local:L1');
  expect(addressText('/library')).toBe('/library');
  expect(addressText('/')).toBe('/');
  // What is written reads back: the same tank.
  for (const id of ['L1', 'A+B', 'a&b=c', 'é/ü?']) {
    const text = addressText('/editor', id);
    expect(parseLocalTank(text.slice(text.indexOf('?')))).toBe(id);
  }
});

test('a workshop tank in the address: ?tank=<id> and ?tank=<id>&version=<n> (decision 3, plan G8)', () => {
  const key = (search: string) => workshopReferenceOfKey(parseAddressTank(search));
  expect(key('?tank=abc_DEF-1')).toEqual({ id: 'abc_DEF-1' });
  expect(key('?tank=abc_DEF-1&version=3')).toEqual({ id: 'abc_DEF-1', version: 3 });
  expect(key('?layout=x&version=3&tank=abc')).toEqual({ id: 'abc', version: 3 });
  // A library tank stays a library tank, and its key is the bare id.
  expect(parseAddressTank('?tank=local:L1')).toBe('L1');
  expect(workshopReferenceOfKey('L1')).toBeNull();
  // Spellings that name no tank: a bad id, a bad or repeated version, a repeated tank, the short `v`.
  for (const bad of [
    '',
    '?version=2',
    '?tank=',
    '?tank=a b',
    '?tank=a/b',
    '?tank=abc&version=0',
    '?tank=abc&version=x',
    '?tank=abc&version=1&version=2',
    '?tank=abc&tank=def',
  ])
    expect(parseAddressTank(bad)).toBeNull();
  // The spelling is `version`, in full words (decision 3); a short `v` is an unknown part and is
  // ignored, so the tank opens at the version the player has.
  expect(key('?tank=abc&v=2')).toEqual({ id: 'abc' });
});

test('a workshop tank is written and read back as the same tank, and never as a library id', () => {
  for (const ref of [{ id: 'abc' }, { id: 'abc', version: 12 }]) {
    const k = workshopTankKey(ref);
    for (const address of ['/editor', '/arena'] as const) {
      const text = addressText(address, k);
      expect(text).toBe(`${address}?tank=${ref.id}${ref.version ? `&version=${ref.version}` : ''}`);
      expect(parseAddressTank(text.slice(text.indexOf('?')))).toBe(k);
    }
    expect(workshopReferenceOfKey(k)).toEqual(ref);
    // Not on the other areas, as for a library tank.
    expect(addressText('/library', k)).toBe('/library');
    expect(addressText('/', k)).toBe('/');
  }
  // No library id can be taken for a workshop tank's key, whatever an imported file called it.
  for (const id of ['workshop:abc', 'abc', 'workshop:abc@2', '@2']) {
    expect(workshopReferenceOfKey(id)).toBeNull();
    expect(workshopTankKey({ id: 'abc' })).not.toBe(id);
  }
});

test('a key that was forged in an address is no workshop tank, and no library id either', () => {
  // `%00` decodes to the NUL that starts a key: the address cannot carry one.
  expect(parseLocalTank('?tank=local:%00workshop:abc@x')).toBeNull();
  expect(parseAddressTank('?tank=local:%00workshop:abc@x')).toBeNull();
  // A key with an id or a version that is not valid reads as none (it used to read as version NaN).
  for (const bad of ['abc@x', 'abc@0', 'abc@1@2', 'a b', '@2', '', 'abc@'])
    expect(workshopReferenceOfKey(`\u0000workshop:${bad}`)).toBeNull();
  expect(workshopReferenceOfKey('\u0000workshop:abc@7')).toEqual({ id: 'abc', version: 7 });
});

test('an unknown address is refused wherever the frame is', () => {
  // (`/workshop` was the example until the workshop became an area of the frame.)
  for (const screen of ['menu', 'game', 'creator', 'library', 'arena', 'workshop'] as const)
    expect(popAction(screen, 'menu', parseAddress('/elsewhere'))).toBe('refuse');
});

test('the workshop is an area like My tanks: opened from the menu, left for wherever the address says', () => {
  expect(addressOf('workshop')).toBe('/workshop');
  expect(entryScreen('/workshop')).toBe('workshop');
  expect(entryScreen('/workshop/tank/abc')).toBe('workshop');
  expect(popAction('menu', null, '/workshop')).toBe('open-workshop');
  expect(popAction('library', null, '/workshop')).toBe('open-workshop');
  expect(popAction('arena', null, '/workshop')).toBe('open-workshop');
  expect(popAction('workshop', null, '/workshop')).toBe('none');
  expect(popAction('workshop', null, '/')).toBe('open-menu');
  expect(popAction('workshop', null, '/library')).toBe('open-library');
  expect(popAction('workshop', null, '/arena')).toBe('open-arena');
  expect(popAction('workshop', null, '/editor')).toBe('open-editor');
  // A run in progress is never left by an address.
  expect(popAction('game', null, '/workshop')).toBe('refuse');
});
