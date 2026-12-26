'use client';
import {
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from 'react';
import { DEFAULT_SETTINGS } from '@/game/core/constants';
import type { Settings } from '@/game/core/types';
import {
  useBindingChoice,
  useDrawSize,
  volumeInput,
  type BindingBox,
  type BindingRefusal,
} from './settings-parts';
import { BubbleText } from './ui';
import type { StageRuntime } from '@/game/services/stage-runtime';
import {
  SETTINGS_SCREEN,
  SETTING_ROWS,
  VOLUME_ROWS,
  HOTKEYS,
  SettingsMotion,
  bindingsOf,
  changeSetting,
  leaveBindings,
  type SettingControl,
  type SettingKey,
  padSetting,
  type Hotkey,
  type SettingsElement,
} from '@/game/core/settings-screen';
import { hotkeyLabel } from '@/game/core/hotkeys';
type Piece = (typeof SETTINGS_SCREEN.pause.settings.pieces)[number];
type Leaf = Piece['children'][number];
const boundsStyle = (p: Leaf): CSSProperties => ({
  left: p.bounds.x,
  top: p.bounds.y,
  width: p.bounds.width,
  height: p.bounds.height,
});
const transform = (p: Leaf) => `translate(${p.x}px,${p.y}px) scale(${p.scaleX},${p.scaleY})`;
const buttonStyle = (p: Leaf): CSSProperties => ({
  width: p.bounds.width,
  height: p.bounds.height,
  transform: `${transform(p)} translate(${p.bounds.x}px,${p.bounds.y}px)`,
});
const artworkOffset = (p: Leaf): CSSProperties => ({
  position: 'absolute',
  left: -p.bounds.x,
  top: -p.bounds.y,
});

/**
 * The authored hot keys screen has five rows and a hidden lock row. The nine bindings are one
 * list of their own instead, placed with (and moving with) the authored first row.
 */
const authoredRow = /^(up|down|left|right|pause|paused|lock|locked|locklabel)(_mc|_txt)?$/i;
const authoredRowCopy = (p: Leaf) => (p.symbol >= 609 && p.symbol <= 613) || p.symbol === 644;
/** Where the list's top left is in the 550x450 box once the screen is in place. */
const BINDINGS_AT = { x: 27, y: 146 };

function BindingList({
  bindings,
  waiting,
  refusal,
  onSelect,
  onSwap,
  onAssist,
  onCancel,
  style,
  cancelAt,
}: {
  bindings: Settings;
  waiting: BindingBox | null;
  refusal: BindingRefusal | null;
  onSelect: (box: BindingBox) => void;
  /** The two entries that are no bindings, each changed over at a press. */
  onSwap: () => void;
  onAssist: () => void;
  onCancel: () => void;
  style: CSSProperties;
  /** The back orb's place, from the list's top left: where the settings page has its own. */
  cancelAt: CSSProperties;
}) {
  const box = (action: Hotkey, pad: boolean) => ({
    type: 'button' as const,
    // The action that keeps a refused key or button.
    'data-holder': (refusal?.action === action && refusal.pad === pad) || undefined,
    'aria-pressed': waiting?.action === action && waiting.pad === pad,
    onClick: () => onSelect({ action, pad }),
  });
  const field = (code: string) => (
    <span className="settings-field" data-unset={!code || undefined}>
      {code ? hotkeyLabel(code) : 'NOT SET'}
    </span>
  );
  return (
    <div className="binding-list" style={style}>
      <p className="binding-hint">Select box, then press key, mouse or gamepad button</p>
      <div className="binding-heads" aria-hidden="true">
        {[0, 1].map((column) => (
          <span key={column}>
            <span>KEY</span>
            <span>PAD</span>
          </span>
        ))}
      </div>
      <div className="binding-grid">
        {HOTKEYS.map(([key, name, label]) => (
          <div key={key} className="binding-pair">
            <button
              {...box(key, false)}
              className="binding-row"
              data-binding={key}
              aria-label={`Change ${name.toLowerCase()} key`}
            >
              <span className="binding-name">{label}:</span>
              {field(bindings[key])}
            </button>
            <button
              {...box(key, true)}
              className="binding-row binding-pad"
              aria-label={`Change ${name.toLowerCase()} gamepad button`}
            >
              {field(bindings[padSetting(key)])}
            </button>
          </div>
        ))}
        {(
          [
            ['swapSticks', 'Swap sticks', onSwap],
            // Aim assist for touch and gamepad aim; the mouse never has it.
            ['aimAssist', 'Aim assist', onAssist],
          ] as const
        ).map(([key, name, toggle]) => (
          <div key={key} className="binding-pair">
            <button
              type="button"
              role="switch"
              aria-checked={bindings[key]}
              aria-label={name}
              className="binding-row binding-swap"
              onClick={toggle}
            >
              <span className="binding-name">{name}:</span>
              <span className="settings-field">{bindings[key] ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        ))}
      </div>
      <p className="binding-refusal" role="alert">
        {refusal?.message}
      </p>
      <button
        type="button"
        className="binding-cancel"
        style={cancelAt}
        aria-label="Back without saving"
        onClick={onCancel}
      >
        BACK
      </button>
    </div>
  );
}

function DrawSizeSlider({
  chosen,
  onChoose,
}: {
  chosen: number | null;
  onChoose: (size: number) => void;
}) {
  const { shown, input } = useDrawSize(chosen, onChoose);
  return (
    <fieldset className="draw-size">
      <legend>Draw size</legend>
      <label htmlFor="draw-size">{shown}×</label>
      <input {...input} id="draw-size" type="range" />
    </fieldset>
  );
}

/** Where a row of the settings page carries a volume slider: the room of its two authored buttons. */
function volumeAt(piece: SettingsElement) {
  for (const volume of VOLUME_ROWS) {
    const places = piece.children.filter((p) => volume.places.some((name) => name === p.name));
    if (places.length < 2) continue;
    const left = Math.min(...places.map((p) => p.x + p.bounds.x * p.scaleX)),
      right = Math.max(...places.map((p) => p.x + (p.bounds.x + p.bounds.width) * p.scaleX));
    return {
      ...volume,
      style: {
        left,
        top: places[0].y + places[0].bounds.y * places[0].scaleY,
        width: right - left,
        height: places[0].bounds.height * places[0].scaleY,
      },
    };
  }
  return null;
}

function VolumeSlider({
  name,
  volume,
  style,
  onChoose,
}: {
  name: string;
  volume: number;
  style: CSSProperties;
  onChoose: (volume: number) => void;
}) {
  const { percent, input } = volumeInput(name, volume, onChoose);
  return (
    <span className="settings-volume" style={style}>
      <input {...input} type="range" />
      <span aria-hidden="true">{percent}%</span>
    </span>
  );
}

/**
 * The settings of the pause screen, which slide in over it: the authored pages, with the hot keys on
 * a page of their own that is saved or not. (The main menu's are `SettingsScreen`.)
 */
export function SettingsPanel({
  settings,
  onChange,
  onClose,
  stage,
  active,
  frozen = false,
  controller,
  onHotkeysChange,
}: {
  settings: Settings;
  onChange: (s: Settings, control?: SettingControl) => void;
  onClose: () => void;
  stage: StageRuntime;
  active: boolean;
  frozen?: boolean;
  controller?: Ref<{ back: () => void }>;
  onHotkeysChange?: (hotkeys: boolean) => void;
}) {
  const [hotkeys, setHotkeys] = useState(false),
    [draft, setDraft] = useState(settings),
    choice = useBindingChoice({ active: active && hotkeys, bindings: draft, onBind: setDraft });
  const [motion] = useState(() => new SettingsMotion());
  const nodes = useRef(new Map<string, HTMLElement>());
  const layer = useRef<HTMLDivElement>(null);
  const current = useRef({ active, hotkeys, frozen });
  useLayoutEffect(() => {
    current.current = { active, hotkeys, frozen };
  }, [active, hotkeys, frozen]);
  useLayoutEffect(() => {
    if (active) motion.returning = false;
  }, [active, motion]);
  useLayoutEffect(
    () =>
      stage.subscribe({
        beforeStep: () =>
          motion.advance(current.current.active, current.current.hotkeys, current.current.frozen),
        draw: () => {
          for (const [id, node] of nodes.current) {
            const [screen, name] = id.split(':');
            const p = (screen === 'settings' ? motion.settings : motion.hotkeys)[name];
            node.style.transform = `translate(${p.x}px,${p.y}px)`;
          }
        },
      }),
    [motion, stage],
  );
  const openHotkeys = () => {
    setDraft(settings);
    choice.stop();
    setHotkeys(true);
    motion.returning = false;
  };
  const leaveHotkeys = (save: boolean) => {
    const kept = leaveBindings(settings, draft, save);
    choice.stop();
    // The page is seen leaving: it shows what is in force.
    setDraft(kept);
    if (save) onChange(kept);
    setHotkeys(false);
    motion.returning = true;
  };
  // Escape and the dialogs' own back never save; only "Save Settings" does.
  const back = () => {
    if (hotkeys) leaveHotkeys(false);
    else onClose();
  };
  useImperativeHandle(controller, () => ({ back }), [back]);
  useLayoutEffect(() => {
    onHotkeysChange?.(hotkeys);
  }, [hotkeys, onHotkeysChange]);
  useLayoutEffect(() => {
    if (active) layer.current?.focus();
  }, [active, hotkeys]);
  const choose = (key: SettingKey, value: Settings[SettingKey]) => {
    onChange(changeSetting(settings, key, value), key === 'efficient' ? 'efficiency' : key);
  };
  const layouts = SETTINGS_SCREEN.pause;
  // The settings page's back orb, which the hot keys page takes the place and look of.
  const backOrb = layouts.settings.pieces.find((p) => p.name === 'btnBack_mc')!;
  const cancelAt = {
    left: layouts.settings.origin.x + backOrb.x + backOrb.bounds.x - BINDINGS_AT.x,
    top: layouts.settings.origin.y + backOrb.y + backOrb.bounds.y - BINDINGS_AT.y,
    width: backOrb.bounds.width,
    height: backOrb.bounds.height,
  };
  const renderLeaf = (
    p: Leaf,
    screen: 'settings' | 'hotkeys',
    row?: (typeof SETTING_ROWS)[number],
  ) => {
    const index = (row?.names as readonly string[] | undefined)?.indexOf(p.name) ?? -1;
    if (row && index >= 0) {
      const value = row.values[index],
        selected = settings[row.key] === value;
      return (
        <label
          className={`authored-option ${selected ? 'selected' : ''}`}
          style={{ transform: transform(p) }}
        >
          <span className="settings-option" style={boundsStyle(p)}>
            {row.labels[index]}
          </span>
          <input
            type="radio"
            name={`setting-${row.key}`}
            aria-label={row.labels[index]}
            checked={selected}
            onChange={() => choose(row.key, value)}
            onClick={() => {
              if (selected) choose(row.key, value);
            }}
            style={boundsStyle(p)}
          />
        </label>
      );
    }
    if (p.field) return null;
    const isHotkeys = p.name === 'btnHotkeys_mc',
      isBack = p.name === 'btnBack_mc';
    if (isHotkeys || isBack)
      return (
        <button
          className={`authored-action ${isBack && screen === 'settings' ? 'back-orb' : ''}`}
          style={buttonStyle(p)}
          aria-label={
            isHotkeys ? 'HotKey Options' : screen === 'hotkeys' ? 'Back to settings' : 'DONE'
          }
          onClick={isHotkeys ? openHotkeys : screen === 'hotkeys' ? () => leaveHotkeys(true) : back}
        >
          <span style={artworkOffset(p)}>
            <span className="settings-action" style={boundsStyle(p)}>
              {p.label?.text ?? (isHotkeys ? 'HotKey Options' : 'BACK')}
            </span>
            <span className="settings-hit" style={boundsStyle(p)} />
          </span>
        </button>
      );
    const title = p.symbol === 619 || p.symbol === 608 || p.name === 'Title_mc';
    if (title)
      return (
        <span className="settings-title" style={{ transform: transform(p), ...boundsStyle(p) }}>
          <BubbleText size={p.label?.size ?? 40}>
            {p.label?.text ?? (screen === 'hotkeys' ? 'Hotkeys' : 'settings')}
          </BubbleText>
        </span>
      );
    const copy = p.symbol >= 626 && p.symbol <= 633 ? null : p.label;
    return copy ? (
      <span
        className="settings-copy"
        style={{ transform: transform(p), ...boundsStyle(p), fontSize: copy.size }}
      >
        {copy.text}
      </span>
    ) : null;
  };
  return (
    <div
      ref={layer}
      className="settings-layers authored-settings"
      tabIndex={-1}
      inert={!active}
      aria-hidden={!active || undefined}
    >
      {(['settings', 'hotkeys'] as const).map((screen) => {
        const layout = layouts[screen],
          selected = (screen === 'hotkeys') === hotkeys;
        return (
          <div
            key={screen}
            className="settings-page"
            data-settings-page={screen}
            inert={!active || !selected}
            aria-hidden={!active || !selected}
            style={{ left: layout.origin.x, top: layout.origin.y }}
          >
            {layout.pieces
              .filter(
                (p) =>
                  // The first row stays, as the place of the binding list; the rest are gone.
                  screen !== 'hotkeys' ||
                  p.name.toLowerCase() === 'up_mc' ||
                  !(authoredRow.test(p.name) || authoredRowCopy(p)),
              )
              .map((piece) => {
                const row = SETTING_ROWS.find((r) => r.name === piece.name);
                const position = (screen === 'settings' ? motion.settings : motion.hotkeys)[
                  piece.name
                ];
                const id = `${screen}:${piece.name}`;
                const volume = screen === 'settings' ? volumeAt(piece) : null;
                const slider = volume ? (
                  <VolumeSlider
                    name={volume.name}
                    volume={settings[volume.key]}
                    style={volume.style}
                    onChoose={(value) => onChange({ ...settings, [volume.key]: value })}
                  />
                ) : null;
                const children =
                  screen === 'hotkeys' && piece.name.toLowerCase() === 'up_mc' ? (
                    <BindingList
                      bindings={draft}
                      waiting={choice.waiting}
                      refusal={choice.refusal}
                      onSelect={choice.select}
                      onSwap={() => {
                        choice.stop();
                        setDraft((old) => ({ ...old, swapSticks: !old.swapSticks }));
                      }}
                      onAssist={() => {
                        choice.stop();
                        setDraft((old) => ({ ...old, aimAssist: !old.aimAssist }));
                      }}
                      onCancel={() => leaveHotkeys(false)}
                      cancelAt={cancelAt}
                      style={{
                        left: BINDINGS_AT.x - layout.origin.x - piece.x,
                        top: BINDINGS_AT.y - layout.origin.y - piece.y,
                      }}
                    />
                  ) : piece.children.length ? (
                    piece.children.map((p) => (
                      <span key={p.name}>{renderLeaf(p, screen, row)}</span>
                    ))
                  ) : (
                    renderLeaf({ ...piece, x: 0, y: 0 }, screen)
                  );
                return (
                  <div
                    key={id}
                    className="settings-piece"
                    data-settings-piece={id}
                    ref={(node) => {
                      if (node) nodes.current.set(id, node);
                      else nodes.current.delete(id);
                    }}
                    // The motion writes the transform from here on.
                    style={{ transform: `translate(${position.x}px,${position.y}px)` }}
                  >
                    {row ? (
                      <fieldset className="settings-row" aria-label={row.label}>
                        {children}
                        {slider}
                      </fieldset>
                    ) : (
                      <>
                        {children}
                        {slider}
                      </>
                    )}
                  </div>
                );
              })}
          </div>
        );
      })}
      {active && !hotkeys ? (
        <DrawSizeSlider
          chosen={settings.drawSize}
          onChoose={(drawSize) => onChange({ ...settings, drawSize })}
        />
      ) : active && hotkeys ? (
        <button
          className="restore-hotkeys"
          onClick={() => {
            choice.stop();
            const { swapSticks, aimAssist } = DEFAULT_SETTINGS;
            setDraft((old) => ({
              ...old,
              ...bindingsOf(DEFAULT_SETTINGS),
              swapSticks,
              aimAssist,
            }));
          }}
        >
          Restore defaults
        </button>
      ) : null}
    </div>
  );
}
