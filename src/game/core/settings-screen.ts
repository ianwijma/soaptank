import type { Settings } from './types';
import { canonicalHotkey, hotkeyLabel } from './hotkeys';
/** The bindable actions as the screen lists them. */
export const HOTKEYS = [
  ['h1', 'Move up', 'Up'],
  ['h2', 'Move down', 'Down'],
  ['h3', 'Move left', 'Left'],
  ['h4', 'Move right', 'Right'],
  ['h5', 'Pause', 'Pause'],
  ['h7', 'Fire', 'Fire'],
  ['h8', 'Secondary fire', 'Secondary'],
  ['h6', 'Target lock', 'Lock'],
  ['h9', 'Map', 'Map'],
] as const;
export type Hotkey = (typeof HOTKEYS)[number][0];
export type PadBinding = Hotkey extends `h${infer N}` ? `g${N}` : never;
/** The setting that holds an action's gamepad button. */
export const padSetting = (action: Hotkey) => `g${action.slice(1)}` as PadBinding;

/**
 * Binds the gamepad button `code` to `action`, refused like a key that another action holds. Pad
 * buttons are compared with pad buttons only: the keys have bindings of their own.
 */
export function bindPadButton(
  settings: Settings,
  action: Hotkey,
  code: string,
): { settings: Settings; holder: null } | { settings: Settings; holder: Hotkey } {
  const holder = HOTKEYS.find(
    ([other]) => other !== action && settings[padSetting(other)] === code,
  )?.[0];
  return holder
    ? { settings, holder }
    : { settings: { ...settings, [padSetting(action)]: code }, holder: null };
}

/**
 * Binds `code` to `action`. A key or button that another action holds is refused: that action
 * keeps it and nothing changes. Escape is never bound: it cancels the choosing and always pauses.
 */
export function bindHotkey(
  settings: Settings,
  action: Hotkey,
  code: string,
): { settings: Settings; holder: null } | { settings: Settings; holder: Hotkey } {
  const bound = canonicalHotkey(code);
  if (bound === 'Escape') return { settings, holder: null };
  const holder = HOTKEYS.find(([other]) => other !== action && settings[other] === bound)?.[0];
  return holder
    ? { settings, holder }
    : { settings: { ...settings, [action]: bound }, holder: null };
}

/** What the player is told about a refused binding. */
export function refusedBinding(code: string, holder: Hotkey, action: Hotkey) {
  const name = (wanted: Hotkey) => HOTKEYS.find(([key]) => key === wanted)![1];
  return `${hotkeyLabel(code)} stays with ${name(holder)}. Pick another for ${name(action)}.`;
}

/** The pointer to the actions that have no key, in the bottom notice's style; empty with none. */
export function unsetKeysNotice(settings: Settings) {
  const names = HOTKEYS.filter(([key]) => !settings[key]).map(([, name]) => name.toUpperCase());
  if (!names.length) return '';
  const last = names.pop()!;
  const list = names.length ? `${names.join(', ')} AND ${last}` : last;
  return `NO KEY SET FOR ${list}: SEE SETTINGS, CONTROLS`;
}

/** The bindings in `settings`: every action's key and pad button. */
export function bindingsOf(settings: Settings) {
  return Object.fromEntries(
    HOTKEYS.flatMap(([key]) => [key, padSetting(key)]).map((key) => [key, settings[key]]),
  );
}

export const VOLUME_ROWS = [
  { key: 'musicVolume', name: 'Music volume' },
  { key: 'soundVolume', name: 'Sound volume' },
] as const;
/**
 * The choices, in the order of the screen, each with the `labels` and `values` of the same index
 * (decisions 169 to 172: Look is Classic / New, Reduced motion is Device / Off / On, Device being null).
 */
export const SETTING_ROWS = [
  { key: 'shake', label: 'Screen shake', values: [false, true], labels: ['Off', 'On'] },
  { key: 'efficient', label: 'Efficiency mode', values: [false, true], labels: ['Off', 'On'] },
  { key: 'look', label: 'Look', values: ['classic', 'new'], labels: ['Classic', 'New'] },
  {
    key: 'reducedMotion',
    label: 'Reduced motion',
    values: [null, false, true],
    labels: ['Device', 'Off', 'On'],
  },
] as const;
export type SettingKey = (typeof SETTING_ROWS)[number]['key'];
/** Which row a change comes from (Efficiency Mode is "efficiency"), for what the change touches. */
export type SettingControl = Exclude<SettingKey, 'efficient'> | 'efficiency';
export function changeSetting<K extends SettingKey>(
  settings: Settings,
  key: K,
  value: Settings[K],
): Settings {
  // Efficiency Mode turns shake off, and its Off turns it on again. It mutes as well, without
  // touching the volumes (`heardVolumes`).
  if (key === 'efficient') return { ...settings, efficient: value as boolean, shake: !value };
  return { ...settings, [key]: value };
}
/**
 * What is played of the player's volumes: nothing under Efficiency Mode, and the volumes themselves
 * again once it is off (decided by the maintainer).
 */
export function heardVolumes({ efficient, soundVolume, musicVolume }: Settings) {
  return efficient ? { sound: 0, music: 0 } : { sound: soundVolume, music: musicVolume };
}
