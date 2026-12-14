import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS, VISIBLE_AREA } from '../src/game/core/constants';
import {
  SETTINGS_SCREEN,
  SETTING_ROWS,
  HOTKEYS,
  bindHotkey,
  bindPadButton,
  changeSetting,
  heardVolumes,
  leaveBindings,
  padSetting,
  refusedBinding,
  unsetKeysNotice,
} from '../src/game/core/settings-screen';
import { validateSettings } from '../src/game/core/profile-validation';

test('the pointer names the actions that have no key, and is empty with none', () => {
  expect(unsetKeysNotice(DEFAULT_SETTINGS)).toBe('');
  expect(unsetKeysNotice({ ...DEFAULT_SETTINGS, h8: '' })).toBe(
    'NO KEY SET FOR SECONDARY FIRE: SEE SETTINGS, HOTKEY OPTIONS',
  );
  expect(unsetKeysNotice({ ...DEFAULT_SETTINGS, h7: '', h8: '', h9: '' })).toBe(
    'NO KEY SET FOR FIRE, SECONDARY FIRE AND MAP: SEE SETTINGS, HOTKEY OPTIONS',
  );
});

test('every action takes a free key or mouse button', () => {
  for (const [action] of HOTKEYS)
    for (const code of ['KeyJ', 'Mouse2']) {
      const result = bindHotkey(DEFAULT_SETTINGS, action, code);
      expect(result).toEqual({ settings: { ...DEFAULT_SETTINGS, [action]: code }, holder: null });
    }
  // Its own binding again is no conflict.
  expect(bindHotkey(DEFAULT_SETTINGS, 'h8', 'Space').holder).toBeNull();
});

test('a conflicting binding is refused and the old action keeps it', () => {
  for (const [action, code, holder] of [
    ['h9', 'Space', 'h8'],
    ['h8', 'Mouse0', 'h7'],
    ['h1', 'KeyM', 'h9'],
    ['h2', 'KeyQ', 'h6'],
  ] as const) {
    const result = bindHotkey(DEFAULT_SETTINGS, action, code);
    expect(result.holder).toBe(holder);
    expect(result.settings).toBe(DEFAULT_SETTINGS);
  }
  // Left and right modifiers are one key.
  const shifted = { ...DEFAULT_SETTINGS, h1: 'ShiftLeft' };
  expect(bindHotkey(shifted, 'h2', 'ShiftRight').holder).toBe('h1');
  expect(refusedBinding('Space', 'h8', 'h9')).toBe(
    'SPACE stays with Secondary fire. Pick another for Map.',
  );
});

test('Escape is bound to no action, Pause included', () => {
  for (const [action] of HOTKEYS)
    expect(bindHotkey(DEFAULT_SETTINGS, action, 'Escape')).toEqual({
      settings: DEFAULT_SETTINGS,
      holder: null,
    });
});

test('every action takes a free pad button, and a held one is refused to another', () => {
  for (const [action] of HOTKEYS)
    expect(bindPadButton(DEFAULT_SETTINGS, action, 'Pad0')).toEqual({
      settings: { ...DEFAULT_SETTINGS, [padSetting(action)]: 'Pad0' },
      holder: null,
    });
  // Its own button again is no conflict.
  expect(bindPadButton(DEFAULT_SETTINGS, 'h7', 'Pad7').holder).toBeNull();
  const refused = bindPadButton(DEFAULT_SETTINGS, 'h9', 'Pad7');
  expect(refused.holder).toBe('h7');
  expect(refused.settings).toBe(DEFAULT_SETTINGS);
  expect(refusedBinding('Pad7', 'h7', 'h9')).toBe('RT stays with Fire. Pick another for Map.');
});

test('a stored profile keeps only pad buttons that exist, each on one action', () => {
  expect(
    validateSettings({ g1: 'Pad12', g2: 'Pad99', g7: 'KeyW', g8: 'Pad7', g9: '' }),
  ).toMatchObject({ g1: 'Pad12', g2: '', g7: 'Pad7', g8: '', g9: '' });
  // A button the player has on a direction wins over a default that is listed after it.
  expect(validateSettings({ g1: 'Pad9' })).toMatchObject({ g1: 'Pad9', g5: '' });
  // The keys are another set: the same action may hold both.
  expect(validateSettings({ h7: 'Mouse0', g7: 'Pad0' })).toMatchObject({
    h7: 'Mouse0',
    g7: 'Pad0',
  });
  // The pointer is about keys: a pad button not set is not named.
  expect(unsetKeysNotice({ ...DEFAULT_SETTINGS, g5: '', g7: '' })).toBe('');
});

test('leaving the hot keys without saving discards every binding change', () => {
  const draft = { ...DEFAULT_SETTINGS, h1: 'ArrowUp', h7: 'Mouse2', h9: '', g7: 'Pad0', g9: '' };
  expect(leaveBindings(DEFAULT_SETTINGS, draft, false)).toBe(DEFAULT_SETTINGS);
  // Saving takes the bindings, the two switches and nothing else from the draft.
  const saved = { ...DEFAULT_SETTINGS, drawSize: 1.5, musicVolume: 0 };
  expect(leaveBindings(saved, { ...draft, swapSticks: true, aimAssist: false }, true)).toEqual({
    ...saved,
    swapSticks: true,
    aimAssist: false,
    h1: 'ArrowUp',
    h7: 'Mouse2',
    h9: '',
    g7: 'Pad0',
    g9: '',
  });
});

test('the efficiency toggle resets its coupled settings', () => {
  const efficient = changeSetting(DEFAULT_SETTINGS, 'efficient', true);
  expect(efficient).toEqual({ ...DEFAULT_SETTINGS, efficient: true, shake: false });
  expect(changeSetting({ ...efficient, drawSize: 0.75 }, 'efficient', false)).toEqual({
    ...DEFAULT_SETTINGS,
    drawSize: 0.75,
  });
});

test("efficiency mutes without touching the volumes, and its Off gives the player's back", () => {
  const chosen = { ...DEFAULT_SETTINGS, musicVolume: 0.4, soundVolume: 0.7 };
  expect(heardVolumes(chosen)).toEqual({ music: 0.4, sound: 0.7 });
  const on = changeSetting(chosen, 'efficient', true);
  expect([on.musicVolume, on.soundVolume]).toEqual([0.4, 0.7]);
  expect(heardVolumes(on)).toEqual({ music: 0, sound: 0 });
  const off = changeSetting(on, 'efficient', false);
  expect(heardVolumes(off)).toEqual({ music: 0.4, sound: 0.7 });
  // Off pressed again, while already off, keeps them too.
  expect(changeSetting(off, 'efficient', false)).toEqual(off);
  // A channel the player had turned off stays off.
  const silent = changeSetting({ ...chosen, soundVolume: 0 }, 'efficient', true);
  expect(heardVolumes(changeSetting(silent, 'efficient', false))).toEqual({ music: 0.4, sound: 0 });
});

test('a choice keeps the draw size, chosen or not', () => {
  for (const drawSize of [null, 2.5]) {
    const before = { ...DEFAULT_SETTINGS, drawSize };
    for (const key of ['shake', 'efficient'] as const)
      expect(changeSetting(before, key, false).drawSize).toBe(drawSize);
  }
});

test('Look and Reduced motion are the two rows after Efficiency, with their choices (169-172)', () => {
  const keys = SETTING_ROWS.map((row) => row.key);
  expect(keys.slice(keys.indexOf('efficient') + 1)).toEqual(['look', 'reducedMotion']);
  const [look, motion] = SETTING_ROWS.slice(-2);
  expect([look.label, motion.label]).toEqual(['Look', 'Reduced motion']);
  expect(look.labels).toEqual(['Classic', 'New']);
  expect(look.values).toEqual(['classic', 'new']);
  expect(motion.labels).toEqual(['Device', 'Off', 'On']);
  expect(motion.values).toEqual([null, false, true]);
});

test('choosing a look or a reduced motion writes only that setting', () => {
  const before = { ...DEFAULT_SETTINGS, look: 'new' as const, reducedMotion: null };
  expect(changeSetting(before, 'look', 'classic')).toEqual({ ...before, look: 'classic' });
  for (const value of [true, false, null])
    expect(changeSetting(before, 'reducedMotion', value)).toEqual({
      ...before,
      reducedMotion: value,
    });
  // Device is what a stored null shows as chosen: the row's first value.
  const [, motion] = SETTING_ROWS.slice(-2);
  expect(motion.values.findIndex((value) => value === before.reducedMotion)).toBe(0);
});

test('the settings pages stand six rows high inside the box, in order, never overlapping', () => {
  // Music, Sound, Screen Shake, Efficiency, Look, Reduced motion: each row's buttons.
  const rows = [
    ['m1', 'm2'],
    ['s1', 's2'],
    ['v1', 'v2'],
    ['e1', 'e2'],
    ['l1', 'l2'],
    ['r1', 'r2', 'r3'],
  ];
  const buttons = (names: readonly string[]) =>
    names.map((name) => {
      const p = SETTINGS_SCREEN.menu.settings.pieces.find((piece) => piece.name === name)!;
      return { ...p, top: p.y + p.bounds.y * p.scaleY };
    });
  const tops = rows.map((names) => buttons(names)[0].top);
  // The authored pitch is 47 (48 once, Shake to Efficiency).
  for (let i = 1; i < tops.length; i++) {
    expect(tops[i] - tops[i - 1]).toBeGreaterThanOrEqual(47 - 1e-9);
    expect(tops[i] - tops[i - 1]).toBeLessThanOrEqual(48 + 1e-9);
  }
  for (const names of rows) {
    const row = buttons(names);
    expect(row.every((b) => b.top === row[0].top)).toBe(true);
    // Side by side, the 3 buttons' last edge stays in the box.
    const last = row[row.length - 1];
    expect(
      SETTINGS_SCREEN.menu.settings.origin.x + last.x + last.bounds.width * last.scaleX,
    ).toBeLessThan(VISIBLE_AREA.width);
  }
  // Below the title, above HotKey Options.
  const { origin, pieces } = SETTINGS_SCREEN.menu.settings;
  const title = pieces.find((p) => p.name === 'depth63')!;
  const hotkeys = pieces.find((p) => p.name === 'hotkeys')!;
  expect(origin.y + tops[0] - 16).toBeGreaterThan(origin.y + title.y + title.bounds.height);
  expect(tops[5] + 28).toBeLessThan(hotkeys.y + hotkeys.bounds.y);
  // The pause page: the same order, 50 px apart, ending above its HotKey Options.
  const pause = SETTINGS_SCREEN.pause.settings.pieces;
  const ys = [
    'Music_mc',
    'Sounds_mc',
    'ScreenShake_mc',
    'EfficientMode_mc',
    'Look_mc',
    'ReducedMotion_mc',
  ].map((name) => pause.find((p) => p.name === name)!.y);
  for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBe(50);
  const hot = pause.find((p) => p.name === 'btnHotkeys_mc')!;
  expect(ys[5] - 11.2 + 28).toBeLessThan(hot.y + hot.bounds.y);
  expect(pause.find((p) => p.name === 'Look_mc')!.children.map((c) => c.name)).toContain('l2');
  // Each row's background reaches the right edge of its last button (a button is 74.4 px wide).
  for (const name of ['EfficientMode_mc', 'Look_mc', 'ReducedMotion_mc']) {
    const row = pause.find((p) => p.name === name)!,
      background = row.children.find((c) => c.name === 'depth1')!,
      last = row.children.filter((c) => c.frames === 3).at(-1)!;
    const edge = background.x + (background.bounds.x + background.bounds.width) * background.scaleX;
    expect(edge).toBeGreaterThanOrEqual(last.x + 74.4 - 0.1);
  }
});
