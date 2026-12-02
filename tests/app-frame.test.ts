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
});

test('paths map to addresses, a trailing slash included, and unknown paths to none', () => {
  expect(parseAddress('/')).toBe('/');
  expect(parseAddress('/editor')).toBe('/editor');
  expect(parseAddress('/editor/')).toBe('/editor');
  expect(parseAddress('/library')).toBe('/library');
  expect(parseAddress('/arena')).toBeNull();
  expect(parseAddress('/library/x')).toBeNull();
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

test('Back from My tanks is the Back button; the editor cannot be entered from it', () => {
  expect(popAction('library', null, '/')).toBe('open-menu');
  expect(popAction('library', null, '/library')).toBe('none');
  expect(popAction('library', null, '/editor')).toBe('refuse');
});

test('the editor and its tank picker leave only toward where the editor came from', () => {
  const cases: [FrameScreen, FrameScreen, string][] = [
    ['creator', 'menu', '/'],
    ['creator', 'game', '/'],
    ['creator', 'library', '/library'],
    ['viewer', 'menu', '/'],
    ['viewer', 'library', '/library'],
  ];
  for (const [current, returnTo, address] of cases)
    expect(popAction(current, returnTo, parseAddress(address))).toBe('exit-editor');
  expect(popAction('creator', 'library', '/')).toBe('refuse');
  expect(popAction('creator', 'game', '/library')).toBe('refuse');
  expect(popAction('creator', 'menu', '/editor')).toBe('none');
  expect(popAction('viewer', 'menu', '/editor')).toBe('none');
});

test('an unknown address is refused wherever the frame is', () => {
  for (const screen of ['menu', 'game', 'creator', 'library', 'viewer'] as const)
    expect(popAction(screen, 'menu', parseAddress('/arena'))).toBe('refuse');
});
