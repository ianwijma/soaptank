import { expect, test } from 'bun:test';
import { showsUpdateNotice } from '../src/game/core/app-update';

const onMainMenu = { runInProgress: false, onMainMenu: true };

test('a ready update shows on the main menu', () => {
  expect(showsUpdateNotice({ ...onMainMenu, updateReady: true })).toBe(true);
});

test('a ready update never shows during a run', () => {
  const run = { updateReady: true, runInProgress: true };
  expect(showsUpdateNotice({ ...run, onMainMenu: false })).toBe(false);
  expect(showsUpdateNotice({ ...run, onMainMenu: true })).toBe(false);
});

test('a ready update waits while another screen or a dialog is open', () => {
  const state = { updateReady: true, runInProgress: false, onMainMenu: false };
  expect(showsUpdateNotice(state)).toBe(false);
});

test('without an update there is no notice', () => {
  expect(showsUpdateNotice({ ...onMainMenu, updateReady: false })).toBe(false);
});
