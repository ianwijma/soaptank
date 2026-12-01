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
    quality: 'low',
  });
  expect(changeSetting({ ...efficient, zoom: 0.7 }, 'efficient', false)).toEqual({
    ...DEFAULT_SETTINGS,
    zoom: 0.7,
  });
});
