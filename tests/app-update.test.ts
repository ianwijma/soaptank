import { expect, test } from 'bun:test';
import { mayReloadForUpdate, showsUpdateNotice } from '../src/game/core/app-update';

const onMainMenu = { runInProgress: false, onMainMenu: true, unsaved: false };

test('a ready update shows on the main menu', () => {
  expect(showsUpdateNotice({ ...onMainMenu, updateReady: true })).toBe(true);
});

test('a ready update never shows during a run', () => {
  for (const shown of [false, true]) {
    const state = { ...onMainMenu, runInProgress: true, onMainMenu: shown };
    expect(showsUpdateNotice({ ...state, updateReady: true })).toBe(false);
    expect(mayReloadForUpdate(state)).toBe(false);
  }
});

test('a ready update waits while another screen or a dialog is open', () => {
  const state = { ...onMainMenu, onMainMenu: false };
  expect(showsUpdateNotice({ ...state, updateReady: true })).toBe(false);
  expect(mayReloadForUpdate(state)).toBe(false);
});

test('no reload is offered while the profile cannot be saved', () => {
  const state = { ...onMainMenu, unsaved: true };
  expect(showsUpdateNotice({ ...state, updateReady: true })).toBe(false);
  expect(mayReloadForUpdate(state)).toBe(false);
});

test('without an update there is no notice', () => {
  expect(showsUpdateNotice({ ...onMainMenu, updateReady: false })).toBe(false);
});
