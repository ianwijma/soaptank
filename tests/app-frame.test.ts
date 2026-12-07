import { expect, test } from 'bun:test';
import {
  addressOf,
  addressText,
  entryScreen,
  parseAddress,
  parseLocalTank,
  popAction,
  type FrameScreen,
} from '../src/game/core/app-frame';

test('each screen has the address the plan gives it; the menu and a run share one', () => {
  expect(addressOf('menu')).toBe('/');
  expect(addressOf('game')).toBe('/');
  expect(addressOf('creator')).toBe('/editor');
  expect(addressOf('viewer')).toBe('/editor');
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

test('Back from My tanks is the Back button; /editor from it is a new tank', () => {
  expect(popAction('library', null, '/')).toBe('open-menu');
  expect(popAction('library', null, '/library')).toBe('none');
  // `/editor` with nothing else means a new tank (plan, section 4), as from the menu.
  expect(popAction('library', null, '/editor')).toBe('open-editor');
});

test('the editor and its tank picker leave only toward where the editor came from', () => {
  const cases: [FrameScreen, FrameScreen, string][] = [
    ['creator', 'menu', '/'],
    ['creator', 'game', '/'],
    ['creator', 'library', '/library'],
  ];
  // Back asks the way the exit button does (its dialog); it never leaves by itself.
  for (const [current, returnTo, address] of cases)
    expect(popAction(current, returnTo, parseAddress(address))).toBe('request-exit');
  // The picker does what its own back does.
  for (const [returnTo, address] of [
    ['menu', '/'],
    ['library', '/library'],
  ] as const)
    expect(popAction('viewer', returnTo, parseAddress(address))).toBe('close-picker');
  expect(popAction('creator', 'library', '/')).toBe('refuse');
  expect(popAction('creator', 'game', '/library')).toBe('refuse');
  expect(popAction('creator', 'menu', '/editor')).toBe('none');
  expect(popAction('viewer', 'menu', '/editor')).toBe('none');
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

test('an unknown address is refused wherever the frame is', () => {
  // (`/workshop` was the example until the workshop became an area of the frame.)
  for (const screen of [
    'menu',
    'game',
    'creator',
    'library',
    'viewer',
    'arena',
    'workshop',
  ] as const)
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
