import { expect, test } from 'bun:test';
import {
  addressOf,
  entryScreen,
  parseAddress,
  popAction,
  undoDelta,
  undoesTraversal,
  type FrameScreen,
} from '../src/game/core/app-frame';

test('each screen has the address the plan gives it; the menu and a run share one', () => {
  expect(addressOf('menu')).toBe('/');
  expect(addressOf('game')).toBe('/');
  expect(addressOf('creator')).toBe('/editor');
  expect(addressOf('viewer')).toBe('/editor');
  expect(addressOf('library')).toBe('/library');
});

test('paths map to addresses, a trailing slash included, and unknown paths to none', () => {
  expect(parseAddress('/')).toBe('/');
  expect(parseAddress('/editor')).toBe('/editor');
  expect(parseAddress('/editor/')).toBe('/editor');
  expect(parseAddress('/library')).toBe('/library');
  expect(parseAddress('/arena')).toBeNull();
  expect(parseAddress('/library/x')).toBeNull();
});

test('a hash or a query on the address never changes the area', () => {
  expect(parseAddress('/editor#a')).toBe('/editor');
  expect(parseAddress('/library?x=1#y')).toBe('/library');
  expect(parseAddress('/#a')).toBe('/');
  expect(parseAddress('/arena#a')).toBeNull();
});

test('a loaded page opens the area its path names, the menu for anything else', () => {
  expect(entryScreen('/')).toBe('menu');
  expect(entryScreen('/editor')).toBe('creator');
  expect(entryScreen('/library')).toBe('library');
  expect(entryScreen('/somewhere-else')).toBe('menu');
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
  for (const screen of ['menu', 'game', 'creator', 'library', 'viewer'] as const)
    expect(popAction(screen, 'menu', parseAddress('/arena'))).toBe('refuse');
});

test('a refusal, the editor request and the picker request put the browser back, never rewrite', () => {
  for (const action of ['refuse', 'request-exit', 'close-picker'] as const)
    expect(undoesTraversal(action)).toBe(true);
  for (const action of ['none', 'open-menu', 'open-library', 'open-editor'] as const)
    expect(undoesTraversal(action)).toBe(false);
});

test('the undo travels the opposite way of the traversal, by its full length', () => {
  expect(undoDelta(3, 2)).toBe(1); // Back reached entry 2: Forward undoes it
  expect(undoDelta(3, 4)).toBe(-1); // Forward reached entry 4: Back undoes it
  expect(undoDelta(5, 2)).toBe(3); // a jump over several entries
  expect(undoDelta(2, 2)).toBe(0);
});
