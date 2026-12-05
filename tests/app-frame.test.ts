import { expect, test } from 'bun:test';
import {
  addressOf,
  entryScreen,
  parseAddress,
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
  expect(parseAddress('/workshop')).toBeNull();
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

test('an unknown address is refused wherever the frame is', () => {
  for (const screen of ['menu', 'game', 'creator', 'library', 'viewer', 'arena'] as const)
    expect(popAction(screen, 'menu', parseAddress('/workshop'))).toBe('refuse');
});
