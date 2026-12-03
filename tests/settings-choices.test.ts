import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { changeSetting } from '../src/game/core/settings-screen';

test('the efficiency toggle resets its coupled settings', () => {
  const efficient = changeSetting(DEFAULT_SETTINGS, 'efficient', true);
  expect(efficient).toEqual({
    ...DEFAULT_SETTINGS,
    efficient: true,
    music: false,
    sound: false,
    shake: false,
  });
  expect(changeSetting({ ...efficient, drawSize: 0.75 }, 'efficient', false)).toEqual({
    ...DEFAULT_SETTINGS,
    drawSize: 0.75,
  });
});

test('a choice keeps the draw size, chosen or not', () => {
  for (const drawSize of [null, 2.5]) {
    const before = { ...DEFAULT_SETTINGS, drawSize };
    for (const key of ['music', 'sound', 'shake', 'efficient'] as const)
      expect(changeSetting(before, key, false).drawSize).toBe(drawSize);
  }
});
