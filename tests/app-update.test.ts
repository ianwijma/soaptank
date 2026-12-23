import { expect, test } from 'bun:test';
import {
  mayReloadForUpdate,
  showsUpdateDialog,
  showsUpdateNotice,
  takesUpdateAtStart,
} from '../src/game/core/app-update';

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

test('the dialog shows once per version, where the notice would', () => {
  const ready = { ...onMainMenu, updateReady: true };
  expect(showsUpdateDialog(ready, 'a', null)).toBe(true);
  expect(showsUpdateDialog(ready, 'a', 'a')).toBe(false);
  expect(showsUpdateDialog(ready, 'b', 'a')).toBe(true);
  expect(showsUpdateDialog(ready, '', null)).toBe(false);
  expect(showsUpdateDialog({ ...ready, runInProgress: true }, 'a', null)).toBe(false);
  expect(showsUpdateDialog({ ...ready, updateReady: false }, 'a', null)).toBe(false);
});

test('the start screen takes a ready update by itself only when loading is stuck there', () => {
  const stuck = { updateReady: true, onStartScreen: true, stuck: true, dialogOpen: false };
  expect(takesUpdateAtStart(stuck)).toBe(true);
  expect(takesUpdateAtStart({ ...stuck, updateReady: false })).toBe(false);
  // Loading goes on: the player is asked on the main menu, as always.
  expect(takesUpdateAtStart({ ...stuck, stuck: false })).toBe(false);
  expect(takesUpdateAtStart({ ...stuck, onStartScreen: false })).toBe(false);
  // The report form is open: its draft stays.
  expect(takesUpdateAtStart({ ...stuck, dialogOpen: true })).toBe(false);
});

test('without an update there is no notice', () => {
  expect(showsUpdateNotice({ ...onMainMenu, updateReady: false })).toBe(false);
});
