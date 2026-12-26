'use client';
import { useId, useState, type ReactNode } from 'react';
import { DEFAULT_SETTINGS } from '@/game/core/constants';
import { hotkeyLabel } from '@/game/core/hotkeys';
import {
  bindingsOf,
  changeSetting,
  HOTKEYS,
  padSetting,
  SETTING_ROWS,
  VOLUME_ROWS,
  type SettingControl,
  type SettingKey,
} from '@/game/core/settings-screen';
import type { Settings } from '@/game/core/types';
import { Chip, Panel, Pill, Segments, Slider, Toggle, Water, Well } from './kit/kit';
import { useBindingChoice, useDrawSize, volumeInput, type BindingBox } from './settings-parts';
import './settings-screen.css';
import { Dialog, Icon } from './ui';

const GROUPS = [
  { id: 'sound', name: 'Sound' },
  { id: 'picture', name: 'Picture' },
  { id: 'controls', name: 'Controls' },
] as const;
type Group = (typeof GROUPS)[number]['id'];
type Change = (settings: Settings, control?: SettingControl) => void;
interface Part {
  settings: Settings;
  onChange: Change;
}

/** One setting: its name, and what sets it. */
const Line = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="settings-line">
    {/* What sets it has the name itself. */}
    <span aria-hidden="true">{name}</span>
    {children}
  </div>
);

function Sound({ settings, onChange }: Part) {
  return VOLUME_ROWS.map(({ key, name }) => {
    const { percent, input } = volumeInput(name, settings[key], (volume) =>
      onChange({ ...settings, [key]: volume }),
    );
    return (
      <Line key={key} name={name.replace(' volume', '')}>
        <span className="settings-slide">
          <Slider {...input} />
          <output aria-hidden="true">{percent}%</output>
        </span>
      </Line>
    );
  });
}

function Picture({ settings, onChange }: Part) {
  const size = useDrawSize(settings.drawSize, (drawSize) => onChange({ ...settings, drawSize }));
  const choose = (key: SettingKey, value: Settings[SettingKey]) =>
    onChange(changeSetting(settings, key, value), key === 'efficient' ? 'efficiency' : key);
  return (
    <>
      <Line name="Draw size">
        <span className="settings-slide">
          <Slider {...size.input} />
          <output aria-hidden="true">{size.shown}×</output>
        </span>
      </Line>
      {SETTING_ROWS.map(({ key, label: name, values, labels }) =>
        key === 'shake' || key === 'efficient' ? (
          <Toggle key={key} label={name} on={settings[key]} onChange={(on) => choose(key, on)} />
        ) : (
          <Line key={key} name={name}>
            <Segments
              label={name}
              options={labels.map((label) => ({ value: label, label }))}
              value={labels[(values as readonly unknown[]).indexOf(settings[key])]!}
              onChange={(label) =>
                choose(key, values[(labels as readonly string[]).indexOf(label)]!)
              }
            />
          </Line>
        ),
      )}
    </>
  );
}

function Controls({ settings, onChange }: Part) {
  const choice = useBindingChoice({ active: true, bindings: settings, onBind: onChange }),
    { waiting, refusal } = choice,
    hint = useId(),
    codeId = ({ action, pad }: BindingBox) => `${hint}${action}${pad ? 'pad' : 'key'}`;
  const change = (next: Partial<Settings>) => {
    choice.stop();
    onChange({ ...settings, ...next });
  };
  const box = (at: BindingBox, name: string, code: string) => {
    const waits = waiting?.action === at.action && waiting.pad === at.pad;
    return (
      <Well
        as="button"
        type="button"
        className="settings-key"
        data-binding={at.pad ? undefined : at.action}
        // The action that keeps a refused key or button.
        data-holder={(refusal?.action === at.action && refusal.pad === at.pad) || undefined}
        data-unset={!code || undefined}
        aria-pressed={waits}
        aria-label={`Change ${name.toLowerCase()} ${at.pad ? 'gamepad button' : 'key'}`}
        // The name says what it changes; what it is now, and how to change it, are read after it.
        aria-describedby={`${codeId(at)} ${hint}`}
        onClick={() => choice.select(at)}
      >
        <span id={codeId(at)} className="settings-code">
          {code ? hotkeyLabel(code) : 'NOT SET'}
        </span>
      </Well>
    );
  };
  return (
    <>
      <p id={hint} className="settings-hint">
        Select a box, then press a key, a mouse button or a gamepad button.
      </p>
      <div className="settings-keys">
        <span aria-hidden="true">Action</span>
        <span aria-hidden="true">Key</span>
        <span aria-hidden="true">Gamepad</span>
        {HOTKEYS.map(([action, name, label]) => (
          <div key={action} className="settings-binding">
            <span aria-hidden="true">{label}</span>
            {box({ action, pad: false }, name, settings[action])}
            {box({ action, pad: true }, name, settings[padSetting(action)])}
          </div>
        ))}
      </div>
      <Toggle
        label="Swap sticks"
        on={settings.swapSticks}
        onChange={(swapSticks) => change({ swapSticks })}
      />
      {/* For touch and gamepad aim; the mouse never has it. */}
      <Toggle
        label="Aim assist"
        on={settings.aimAssist}
        onChange={(aimAssist) => change({ aimAssist })}
      />
      <Pill
        className="settings-restore"
        onClick={() => {
          const { swapSticks, aimAssist } = DEFAULT_SETTINGS;
          change({ ...bindingsOf(DEFAULT_SETTINGS), swapSticks, aimAssist });
        }}
      >
        Restore defaults
      </Pill>
      {/* In sight wherever the list is scrolled to: next to the box that was pressed it says why. */}
      <p className="settings-refusal" role="alert">
        {refusal?.message}
      </p>
    </>
  );
}

const PARTS = { sound: Sound, picture: Picture, controls: Controls };

/**
 * The settings: three groups, each on a panel, with their names beside it (above it on a phone held
 * upright). They fill the window beside the stage. From the main menu they lie above home in the reef;
 * during a run they lie over the paused game, in the game's clear glass (decision 294). Everything is
 * in force at once; there is nothing to save.
 */
export function SettingsScreen({
  settings,
  onChange,
  onClose,
  onAccount,
  duringRun,
}: Part & {
  onClose: () => void;
  /** Opens the account dialog (log in, log out). Left out during a run. */
  onAccount?: () => void;
  /** Over a paused run: the pause key leaves the settings and goes on playing. */
  duringRun?: { pauseKey: string; onPlayOn: () => void };
}) {
  const [group, setGroup] = useState<Group>('sound'),
    // Counts the times another window was opened over it. The group starts anew then: a box that still
    // waits for a key would take what is typed there.
    [covers, setCovers] = useState(0),
    Shown = PARTS[group];
  const screen = (
    <div className="settings-window" data-menu-place={duringRun ? undefined : 'settings'}>
      <Dialog
        title="Settings"
        onClose={onClose}
        // Not among the controls, where that key may just be the one to change.
        closeKey={group === 'controls' ? undefined : duringRun?.pauseKey || undefined}
        onShortcutClose={duringRun?.onPlayOn}
        className="stage-dialog settings-screen"
      >
        <header className="settings-top">
          <Pill data-round aria-label="DONE" onClick={onClose}>
            <Icon name="back" size={20} />
          </Pill>
          <span className="settings-name" aria-hidden="true">
            SETTINGS
          </span>
          {onAccount ? (
            <Pill
              className="settings-account"
              onClick={() => {
                setCovers(covers + 1);
                onAccount();
              }}
            >
              Account
            </Pill>
          ) : null}
        </header>
        <div className="settings-middle">
          <nav className="settings-groups" aria-label="Groups of settings">
            {GROUPS.map(({ id, name }) => (
              <Chip key={id} on={id === group} onClick={() => setGroup(id)}>
                {name}
              </Chip>
            ))}
          </nav>
          <Panel className="settings-sheet" data-group={group}>
            <h3>{GROUPS.find(({ id }) => id === group)!.name}</h3>
            <div key={`${group} ${covers}`} className="kit-scroll settings-lines">
              <Shown settings={settings} onChange={onChange} />
            </div>
          </Panel>
        </div>
      </Dialog>
    </div>
  );
  return duringRun ? <Water kind="clear">{screen}</Water> : screen;
}
