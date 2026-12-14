import { afterEach, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import {
  FX_BUDGET_EFFICIENT,
  FX_BUDGET_NORMAL,
  FX_BUDGET_REDUCED,
  fxBudgetFor,
} from '../src/game/render/fx/fx-system';
import {
  deviceReducedMotion,
  onDeviceReducedMotionChange,
  reducedMotionOn,
} from '../src/game/render/reduced-motion';

const g = globalThis as unknown as { window?: unknown };
const realWindow = g.window;
afterEach(() => {
  g.window = realWindow;
});

test('the defaults: the new look and reduced motion follows the device', () => {
  expect(DEFAULT_SETTINGS.look).toBe('new');
  expect(DEFAULT_SETTINGS.reducedMotion).toBeNull();
});

test('reducedMotionOn: the player wins, null follows the device', () => {
  expect(reducedMotionOn({ reducedMotion: null }, true)).toBe(true);
  expect(reducedMotionOn({ reducedMotion: null }, false)).toBe(false);
  expect(reducedMotionOn({ reducedMotion: false }, true)).toBe(false);
  expect(reducedMotionOn({ reducedMotion: true }, false)).toBe(true);
});

test('the FX budgets: normal 400/24, efficiency 120/8, reduced 0 particles and 8 rings; reduced wins', () => {
  expect(FX_BUDGET_NORMAL).toEqual({ particles: 400, rings: 24 });
  expect(FX_BUDGET_EFFICIENT).toEqual({ particles: 120, rings: 8 });
  expect(FX_BUDGET_REDUCED).toEqual({ particles: 0, rings: 8 });
  expect(fxBudgetFor({ efficient: false, reduced: false })).toBe(FX_BUDGET_NORMAL);
  expect(fxBudgetFor({ efficient: true, reduced: false })).toBe(FX_BUDGET_EFFICIENT);
  expect(fxBudgetFor({ efficient: false, reduced: true })).toBe(FX_BUDGET_REDUCED);
  expect(fxBudgetFor({ efficient: true, reduced: true })).toBe(FX_BUDGET_REDUCED);
});

test('without a window or matchMedia the device does not ask for reduced motion', () => {
  g.window = undefined;
  expect(deviceReducedMotion()).toBe(false);
  expect(onDeviceReducedMotionChange(() => {})()).toBeUndefined();
  g.window = {};
  expect(deviceReducedMotion()).toBe(false);
});

test('the device value and its changes come from the media query, and unsubscribing stops them', () => {
  let listener: ((e: { matches: boolean }) => void) | null = null;
  const query = {
    matches: true,
    addEventListener: (_: string, l: (e: { matches: boolean }) => void) => (listener = l),
    removeEventListener: () => (listener = null),
  };
  let asked = '';
  g.window = {
    matchMedia: (q: string) => {
      asked = q;
      return query;
    },
  };
  expect(deviceReducedMotion()).toBe(true);
  expect(asked).toBe('(prefers-reduced-motion: reduce)');
  const seen: boolean[] = [];
  const stop = onDeviceReducedMotionChange((on) => seen.push(on));
  listener!({ matches: false });
  expect(seen).toEqual([false]);
  stop();
  expect(listener).toBeNull();
});
