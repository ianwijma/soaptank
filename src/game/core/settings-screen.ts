import geometry from '../data/settings-geometry.json';
import type { Settings } from './types';
import { displayPixel } from './display-values';
import { canonicalHotkey, hotkeyLabel } from './hotkeys';
export interface SettingsLeaf {
  name: string;
  symbol: number;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  bounds: { x: number; y: number; width: number; height: number };
  frames: number;
  label: { text: string; size: number; font: string } | null;
  field: { size: number; align: number; font: number; ascent: number } | null;
}
export interface SettingsElement extends SettingsLeaf {
  children: SettingsLeaf[];
}
export interface SettingsLayout {
  origin: { x: number; y: number };
  out: Record<string, { x: number; y: number }>;
  pieces: SettingsElement[];
}
const round2 = (n: number) => Math.round(n * 100) / 100;
/** One authored Off/On button's width on the page (a 93 px symbol at 0.8): the step of a button row. */
const BUTTON_STEP = 74.4;
/** A label's box width for `text`: the menu's size 10 is about 5.5 px a letter, pause's 12 about 6.5. */
const labelWidth = (text: string, letter = 5.5) => round2(text.length * letter + 2);

/**
 * The menu's settings page with the two rows of decision 169 under Efficiency Mode: Look (two
 * buttons) and Reduced motion (three). They are derived from the authored Efficiency row, so the
 * artwork's geometry file stays as it came. The four authored rows are lifted by two row pitches
 * (47 px each, the authored pitch) to make room, which puts the stack's last row where Efficiency
 * stood: nothing moves below it (HotKey Options, Back) and the first label stays under the title.
 */
function menuSettings(base: SettingsLayout): SettingsLayout {
  const lift = 94;
  const lifted = new Set([
    ...['m1', 'm2', 's1', 's2', 'v1', 'v2', 'e1', 'e2'],
    ...['depth29', 'depth30', 'depth31', 'depth36'],
    ...['depth81', 'depth82', 'depth83', 'depth84', 'depth88', 'depth89', 'depth90', 'depth91'],
  ]);
  const pieces = base.pieces.map((p) => (lifted.has(p.name) ? { ...p, y: round2(p.y - lift) } : p));
  const button = pieces.find((p) => p.name === 'e1')!,
    label = pieces.find((p) => p.name === 'depth36')!;
  const row = (names: string[], labelName: string, text: string, y: number): SettingsElement[] => [
    ...names.map((name, i) => ({
      ...structuredClone(button),
      name,
      x: round2(button.x + i * BUTTON_STEP),
      y,
    })),
    {
      ...structuredClone(label),
      name: labelName,
      y: round2(y - (button.y - label.y)),
      bounds: { ...label.bounds, width: labelWidth(text) },
      label: { ...label.label!, text },
    },
  ];
  const after = pieces.findIndex((p) => p.name === 'depth36') + 1;
  pieces.splice(
    after,
    0,
    ...row(['l1', 'l2'], 'LookLabel', 'Look:', round2(button.y + 47)),
    ...row(['r1', 'r2', 'r3'], 'ReducedMotionLabel', 'Reduced motion:', round2(button.y + 94)),
  );
  return { ...base, pieces };
}

/**
 * The pause screen's settings page, the same two rows under Efficiency Mode. The four authored rows
 * move up to a 50 px pitch (the authored 52 to 55, a little closer) so that six rows end where the
 * authored four ended, above HotKey Options. Music stands where its raise (26 px, for the tank to
 * show between the sliders) took it: the tank now shows through all of the glass.
 */
const PAUSE_ROW_Y = {
  Music_mc: -104,
  Sounds_mc: -54,
  ScreenShake_mc: -4,
  EfficientMode_mc: 46,
  Look_mc: 96,
  ReducedMotion_mc: 146,
} as const;
function pauseSettings(base: SettingsLayout): SettingsLayout {
  const authored = base.pieces.find((p) => p.name === 'EfficientMode_mc')!;
  const row = (name: string, names: string[], text: string): SettingsElement => {
    const background = authored.children.find((c) => c.name === 'depth1')!,
      button = authored.children.find((c) => c.name === 'v2')!,
      heading = authored.children.find((c) => c.name === 'depth8')!;
    // The authored background spans the two buttons of the Efficiency row; a longer row stretches it
    // so that its left edge stays and its right edge meets the last button's.
    const reach = button.x + names.length * BUTTON_STEP - background.bounds.x,
      scaleX = Math.max(1, reach / background.bounds.width);
    return {
      ...structuredClone(authored),
      name,
      y: PAUSE_ROW_Y[name as keyof typeof PAUSE_ROW_Y],
      children: [
        {
          ...structuredClone(background),
          scaleX,
          x: round2(-background.bounds.x * (scaleX - 1)),
        },
        ...names.map((child, i) => ({
          ...structuredClone(button),
          name: child,
          x: round2(button.x + i * BUTTON_STEP),
        })),
        {
          ...structuredClone(heading),
          bounds: { ...heading.bounds, width: labelWidth(text, 6.5) },
          label: { ...heading.label!, text },
        },
      ],
    };
  };
  const pieces = base.pieces.map((p) =>
    p.name in PAUSE_ROW_Y ? { ...p, y: PAUSE_ROW_Y[p.name as keyof typeof PAUSE_ROW_Y] } : p,
  );
  pieces.splice(
    pieces.findIndex((p) => p.name === 'EfficientMode_mc') + 1,
    0,
    // The pause screen's headings have no colon (the authored ones: "Screen Shake").
    row('Look_mc', ['l1', 'l2'], 'Look'),
    row('ReducedMotion_mc', ['r1', 'r2', 'r3'], 'Reduced motion'),
  );
  return { ...base, pieces };
}
export const SETTINGS_SCREEN: Record<
  'menu' | 'pause',
  Record<'settings' | 'hotkeys', SettingsLayout>
> = {
  menu: { ...geometry.menu, settings: menuSettings(geometry.menu.settings) },
  pause: { ...geometry.pause, settings: pauseSettings(geometry.pause.settings) },
};
/** The bindable actions as the screen lists them, down the first column and then the second. */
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
  return `NO KEY SET FOR ${list}: SEE SETTINGS, HOTKEY OPTIONS`;
}

/** The bindings in `settings`: every action's key and pad button. */
export function bindingsOf(settings: Settings) {
  return Object.fromEntries(
    HOTKEYS.flatMap(([key]) => [key, padSetting(key)]).map((key) => [key, settings[key]]),
  );
}

/**
 * What leaving the hot keys screen puts in force: all of the draft's bindings and its two switches
 * (the swap of the touch sticks and aim assist), or none of them.
 */
export function leaveBindings(saved: Settings, draft: Settings, save: boolean): Settings {
  if (!save) return saved;
  const { swapSticks, aimAssist } = draft;
  return { ...saved, ...bindingsOf(draft), swapSticks, aimAssist };
}
/**
 * The volumes, each with the row of the authored screen it stands in: the places of the two
 * buttons that row had (Off and On), which the slider takes.
 */
export const VOLUME_ROWS = [
  { key: 'musicVolume', name: 'Music volume', places: ['m1', 'm2'] },
  { key: 'soundVolume', name: 'Sound volume', places: ['s1', 's2'] },
] as const;
/**
 * The rows of choices, in the order of the screen. `names` are a row's buttons in the pause screen's
 * group, `menuNames` in the menu's flat page, each with the `labels` and `values` of the same index
 * (decisions 169 to 172: Look is Classic / New, Reduced motion is Device / Off / On, Device being null).
 */
export const SETTING_ROWS = [
  {
    name: 'ScreenShake_mc',
    key: 'shake',
    label: 'Screen Shake',
    names: ['v1', 'v2'],
    menuNames: ['v1', 'v2'],
    values: [false, true],
    labels: ['Off', 'On'],
  },
  {
    name: 'EfficientMode_mc',
    key: 'efficient',
    label: 'Efficiency Mode (Slow Computers)',
    names: ['v2', 'v1'],
    menuNames: ['e1', 'e2'],
    values: [false, true],
    labels: ['Off', 'On'],
  },
  {
    name: 'Look_mc',
    key: 'look',
    label: 'Look',
    names: ['l1', 'l2'],
    menuNames: ['l1', 'l2'],
    values: ['classic', 'new'],
    labels: ['Classic', 'New'],
  },
  {
    name: 'ReducedMotion_mc',
    key: 'reducedMotion',
    label: 'Reduced motion',
    names: ['r1', 'r2', 'r3'],
    menuNames: ['r1', 'r2', 'r3'],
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
/** Gates see preceding setters in the same frame. */
export class SettingsMotion {
  readonly settings = Object.fromEntries(
    SETTINGS_SCREEN.pause.settings.pieces.map((p) => [
      p.name,
      {
        x: p.x,
        y: SETTINGS_SCREEN.pause.settings.out[
          p.name === 'btnBack_mc' ? 'ButtonSettingsOut2_mc' : 'ButtonSettingsOut_mc'
        ].y,
      },
    ]),
  );
  readonly hotkeys = Object.fromEntries(
    SETTINGS_SCREEN.pause.hotkeys.pieces.map((p) => [
      p.name,
      { x: p.x, y: SETTINGS_SCREEN.pause.hotkeys.out.ButtonSettingsOut_mc.y },
    ]),
  );
  seen = false;
  returning = false;
  advance(active: boolean, hotkeys: boolean, frozen = false) {
    if (frozen || (!active && !this.seen)) return;
    if (active) this.seen = true;
    const enter = (
      positions: Record<string, { x: number; y: number }>,
      pieces: SettingsElement[],
      order: string[],
      gate: number,
    ) => {
      for (let i = 0; i < order.length; i++) {
        if (i && positions[order[i - 1]].y >= gate) continue;
        const name = order[i],
          target = pieces.find((p) => p.name === name)!,
          p = positions[name];
        p.x = displayPixel(p.x * 0.9 + target.x * 0.1);
        p.y = displayPixel(p.y * 0.9 + target.y * 0.1);
      }
    };
    const retract = (positions: Record<string, { x: number; y: number }>, backSeparate = false) => {
      for (const [name, p] of Object.entries(positions)) {
        const y =
          backSeparate && name === 'btnBack_mc'
            ? SETTINGS_SCREEN.pause.settings.out.ButtonSettingsOut2_mc.y
            : backSeparate
              ? SETTINGS_SCREEN.pause.settings.out.ButtonSettingsOut_mc.y
              : SETTINGS_SCREEN.pause.hotkeys.out.ButtonSettingsOut_mc.y;
        p.y = displayPixel(p.y * 0.93 + y * 0.07);
      }
    };
    if (active && !hotkeys)
      enter(
        this.settings,
        SETTINGS_SCREEN.pause.settings.pieces,
        [
          'Title_mc',
          'Music_mc',
          'Sounds_mc',
          'ScreenShake_mc',
          'EfficientMode_mc',
          'Look_mc',
          'ReducedMotion_mc',
          'btnHotkeys_mc',
          'btnBack_mc',
        ],
        200,
      );
    else retract(this.settings, true);
    if (active && hotkeys) {
      enter(
        this.hotkeys,
        SETTINGS_SCREEN.pause.hotkeys.pieces,
        ['Title_mc', 'Up_mc', 'Down_mc', 'Left_mc', 'Right_mc', 'Paused_mc'],
        400,
      );
      // Back and the inactive lock row share Pause's gate; neither gates the other.
      if (this.hotkeys.Paused_mc.y < 400)
        for (const name of ['btnBack_mc', 'Locked_mc']) {
          const p = this.hotkeys[name],
            target = SETTINGS_SCREEN.pause.hotkeys.pieces.find((p) => p.name === name)!;
          p.x = displayPixel(p.x * 0.9 + target.x * 0.1);
          p.y = displayPixel(p.y * 0.9 + target.y * 0.1);
        }
    } else if (active && this.returning) retract(this.hotkeys);
  }
}
