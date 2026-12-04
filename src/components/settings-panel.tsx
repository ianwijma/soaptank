'use client';
import {
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from 'react';
import { DEFAULT_SETTINGS, VISIBLE_AREA, VOLUME_STEPS } from '@/game/core/constants';
import { DRAW_SIZE_MAX, DRAW_SIZE_MIN, DRAW_SIZE_STEP } from '@/game/core/draw-size';
import type { Settings } from '@/game/core/types';
import { deviceDrawSize } from '@/game/services/device-draw-size';
import { BubbleText, Dialog } from './ui';
import type { StageRuntime } from '@/game/services/stage-runtime';
import {
  SETTINGS_SCREEN,
  SETTING_ROWS,
  HOTKEYS,
  SettingsMotion,
  changeSetting,
  type Hotkey,
  type SettingsElement,
  type SettingsLayout,
} from '@/game/core/settings-screen';
import { canonicalHotkey, hotkeyLabel, validHotkey } from '@/game/core/hotkeys';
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
 * The draw size, shown as the device's default until one is chosen. A choice rescales the whole
 * stage, this slider included, so a pointer drag only moves the thumb and applies on release:
 * applying while dragging would move the track under the pointer and run away to an end.
 */
function DrawSizeSlider({
  chosen,
  onChoose,
}: {
  chosen: number | null;
  onChoose: (size: number) => void;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const drag = useRef<{ value: number | null; listeners: AbortController } | null>(null);
  const shown = dragged ?? chosen ?? deviceDrawSize();
  const release = () => {
    if (!drag.current) return;
    const { value, listeners } = drag.current;
    listeners.abort();
    drag.current = null;
    setDragged(null);
    if (value != null) onChoose(value);
  };
  // The end of a drag is heard on the window, in case a browser does not tell the input. A
  // cancelled pointer (a touch gesture the browser takes over) applies what the slider shows.
  const startDrag = (pointerId: number) => {
    if (drag.current) return;
    const listeners = new AbortController();
    drag.current = { value: null, listeners };
    const end = (event: PointerEvent) => {
      if (event.pointerId === pointerId) release();
    };
    const options = { capture: true, signal: listeners.signal };
    window.addEventListener('pointerup', end, options);
    window.addEventListener('pointercancel', end, options);
  };
  // Closed mid-drag: the panel is gone, so only stop listening and apply nothing.
  useLayoutEffect(() => () => drag.current?.listeners.abort(), []);
  return (
    <fieldset className="draw-size">
      <legend>Draw size</legend>
      <label htmlFor="draw-size">{shown}×</label>
      <input
        id="draw-size"
        aria-label="Draw size"
        aria-valuetext={`${shown}×`}
        type="range"
        min={DRAW_SIZE_MIN}
        max={DRAW_SIZE_MAX}
        step={DRAW_SIZE_STEP}
        value={shown}
        onPointerDown={(e) => {
          if (e.button === 0) startDrag(e.pointerId);
        }}
        onBlur={release}
        onChange={(e) => {
          const value = Number(e.target.value);
          if (!drag.current) return onChoose(value);
          drag.current.value = value;
          setDragged(value);
        }}
      />
    </fieldset>
  );
}

/** Each volume belongs to the switch with these two buttons; the name holds the row's heading. */
const VOLUMES = [
  { key: 'musicVolume', buttons: ['m1', 'm2'], name: 'Music volume' },
  { key: 'soundVolume', buttons: ['s1', 's2'], name: 'Sound volume' },
] as const;
/** Room for the row's heading ("Music", "Sound:"), and the slider's height. */
const VOLUME_HEADING = 48;
const VOLUME_HEIGHT = 16;

/**
 * Where a piece of the settings screen carries a volume slider: on its switch's heading line, just
 * above the two buttons and no wider than they are. The pause screen groups a row's buttons in one
 * piece; the menu has them as two pieces, and the slider goes with the later one, so that it
 * follows its switch in the tab order.
 */
function volumeAt(layout: SettingsLayout, piece: SettingsElement) {
  const grouped = piece.children.length > 0;
  for (const volume of VOLUMES) {
    const buttons = (grouped ? piece.children : layout.pieces).filter((p) =>
      volume.buttons.some((name) => name === p.name),
    );
    if (buttons.length < 2 || (!grouped && buttons[1].name !== piece.name)) continue;
    const origin = grouped ? { x: 0, y: 0 } : piece;
    const left = Math.min(...buttons.map((p) => p.x + p.bounds.x * p.scaleX)),
      right = Math.max(...buttons.map((p) => p.x + (p.bounds.x + p.bounds.width) * p.scaleX)),
      top = buttons[0].y + buttons[0].bounds.y * buttons[0].scaleY;
    return {
      ...volume,
      style: {
        left: left - origin.x + VOLUME_HEADING,
        top: top - origin.y - VOLUME_HEIGHT - 2,
        width: right - left - VOLUME_HEADING,
        height: VOLUME_HEIGHT,
      },
    };
  }
  return null;
}

/** A volume in percent. It applies as the thumb moves; the Off switch stays separate. */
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
  const percent = Math.round(volume * 100);
  return (
    <span className="settings-volume" style={style}>
      <input
        aria-label={name}
        aria-valuetext={`${percent}%`}
        type="range"
        min={0}
        max={100}
        step={100 / VOLUME_STEPS}
        value={percent}
        onChange={(e) => onChoose(Number(e.target.value) / 100)}
      />
      <span aria-hidden="true">{percent}%</span>
    </span>
  );
}

export function SettingsPanel({
  settings,
  onChange,
  onClose,
  overPause = false,
  stage,
  active = true,
  frozen = false,
  embedded = false,
  controller,
  onHotkeysChange,
}: {
  settings: Settings;
  onChange: (s: Settings, control?: 'shake' | 'efficiency') => void;
  onClose: () => void;
  overPause?: boolean;
  stage?: StageRuntime;
  active?: boolean;
  frozen?: boolean;
  embedded?: boolean;
  controller?: Ref<{ back: () => void }>;
  onHotkeysChange?: (hotkeys: boolean) => void;
}) {
  const [binding, setBinding] = useState<Hotkey | null>(null),
    [hotkeys, setHotkeys] = useState(false),
    [draft, setDraft] = useState(settings);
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
  useLayoutEffect(() => {
    if (!overPause || !stage) return;
    return stage.subscribe({
      beforeStep: () =>
        motion.advance(current.current.active, current.current.hotkeys, current.current.frozen),
      draw: () => {
        for (const [id, node] of nodes.current) {
          const [screen, name] = id.split(':');
          const p = (screen === 'settings' ? motion.settings : motion.hotkeys)[name];
          node.style.transform = `translate(${p.x}px,${p.y}px)`;
        }
      },
    });
  }, [motion, overPause, stage]);
  useLayoutEffect(() => {
    if (!active || !hotkeys || !binding) return;
    const keyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (validHotkey(event.code))
        setDraft((old) => ({ ...old, [binding]: canonicalHotkey(event.code) }));
    };
    window.addEventListener('keydown', keyDown, true);
    return () => window.removeEventListener('keydown', keyDown, true);
  }, [active, hotkeys, binding]);
  const openHotkeys = () => {
    setDraft(settings);
    setBinding(null);
    setHotkeys(true);
    motion.returning = false;
  };
  const back = () => {
    setBinding(null);
    if (hotkeys) {
      onChange({ ...settings, ...Object.fromEntries(HOTKEYS.map(([key]) => [key, draft[key]])) });
      setHotkeys(false);
      motion.returning = true;
    } else onClose();
  };
  useImperativeHandle(controller, () => ({ back }), [back]);
  useLayoutEffect(() => {
    onHotkeysChange?.(hotkeys);
  }, [hotkeys, onHotkeysChange]);
  useLayoutEffect(() => {
    if (active) layer.current?.focus();
  }, [active, hotkeys]);
  const choose = (key: (typeof SETTING_ROWS)[number]['key'], value: string | number | boolean) => {
    onChange(
      changeSetting(settings, key, value),
      key === 'shake' ? 'shake' : key === 'efficient' ? 'efficiency' : undefined,
    );
  };
  const layouts = overPause ? SETTINGS_SCREEN.pause : SETTINGS_SCREEN.menu;
  const keyFor = (name: string) =>
    HOTKEYS.find(([, , , short]) => name === `${short}_mc` || name === `${short}_txt`);
  const renderLeaf = (
    p: Leaf,
    screen: 'settings' | 'hotkeys',
    row?: (typeof SETTING_ROWS)[number],
  ) => {
    if (
      p.name === 'lock_mc' ||
      p.name === 'lock_txt' ||
      p.name === 'lockLabel_mc' ||
      p.name === 'lock_label'
    )
      return null;
    const entry =
      row ??
      SETTING_ROWS.find((r) =>
        (r.key === 'efficient' ? ['e1', 'e2'] : r.names).some((n) => n === p.name),
      );
    const names = entry?.key === 'efficient' && !overPause ? ['e1', 'e2'] : entry?.names;
    const index = names?.findIndex((n) => n === p.name) ?? -1;
    if (entry && index >= 0) {
      const value = entry.values[index],
        selected = settings[entry.key] === value;
      const option = (
        <label
          className={`authored-option ${selected ? 'selected' : ''}`}
          style={{ transform: transform(p) }}
        >
          <span className="settings-option" style={boundsStyle(p)}>
            {entry.labels[index]}
          </span>
          <input
            type="radio"
            name={`setting-${entry.key}`}
            aria-label={entry.labels[index]}
            checked={selected}
            onChange={() => choose(entry.key, value)}
            onClick={() => {
              if (selected) choose(entry.key, value);
            }}
            style={boundsStyle(p)}
          />
        </label>
      );
      return row ? (
        option
      ) : (
        <fieldset className="settings-single-group" aria-label={entry.label}>
          {option}
        </fieldset>
      );
    }
    const key = keyFor(p.name);
    if (key && p.name.endsWith('_mc')) {
      const fields = overPause
        ? layouts.hotkeys.pieces.find((piece) => piece.name === key[2])!.children
        : layouts.hotkeys.pieces;
      const field = fields.find((piece) => piece.name === `${key[3]}_txt`)!;
      const origin = overPause ? p : layouts.hotkeys.pieces.find((piece) => piece.name === p.name)!;
      const x = Math.min(p.bounds.x, field.x + field.bounds.x - origin.x),
        y = Math.min(p.bounds.y, field.y + field.bounds.y - origin.y);
      const hit = {
        ...p,
        bounds: {
          x,
          y,
          width:
            Math.max(
              p.bounds.x + p.bounds.width,
              field.x + field.bounds.x + field.bounds.width - origin.x,
            ) - x,
          height:
            Math.max(
              p.bounds.y + p.bounds.height,
              field.y + field.bounds.y + field.bounds.height - origin.y,
            ) - y,
        },
      };
      return (
        <button
          className="authored-key"
          aria-label={`Change ${key[1].toLowerCase()} key`}
          aria-pressed={binding === key[0]}
          style={buttonStyle(hit)}
          onClick={() => setBinding(key[0])}
        >
          <span style={artworkOffset(hit)}>
            <span
              className={`settings-key ${binding === key[0] ? 'binding' : ''}`}
              style={boundsStyle(p)}
            />
            <span className="settings-hit" style={boundsStyle(hit)} />
          </span>
        </button>
      );
    }
    if (p.field) {
      const text = key ? hotkeyLabel(draft[key[0]]) : '';
      return (
        <span
          className="settings-field"
          style={{
            ...boundsStyle(p),
            left: p.x + p.bounds.x + 2,
            top: p.y + p.bounds.y + 2 + p.field.size * (p.field.ascent / 1024 - 1),
            fontSize: p.field.size,
          }}
        >
          <BubbleText size={p.field.size}>{text}</BubbleText>
        </span>
      );
    }
    const isHotkeys = p.name === 'btnHotkeys_mc' || p.name === 'hotkeys';
    const isBack =
      p.name === 'btnBack_mc' ||
      (screen === 'settings' ? p.name === 'back_btn' : p.name === 'backSettings');
    // Main-menu back_btn remains attached on frame2, but is parked under the hotkey layout.
    if (screen === 'hotkeys' && p.name === 'back_btn') return null;
    if (isHotkeys || isBack)
      return (
        <button
          className={`authored-action ${isBack && screen === 'settings' ? 'back-orb' : ''}`}
          style={buttonStyle(p)}
          aria-label={
            isHotkeys ? 'HotKey Options' : screen === 'hotkeys' ? 'Back to settings' : 'DONE'
          }
          onClick={isHotkeys ? openHotkeys : back}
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
  const content = (
    <div
      ref={layer}
      className={`settings-layers ${embedded ? 'authored-settings' : ''}`}
      tabIndex={-1}
      inert={embedded && !active}
      aria-hidden={(embedded && !active) || undefined}
    >
      {(['settings', 'hotkeys'] as const)
        .filter((screen) => overPause || (hotkeys ? screen === 'hotkeys' : screen === 'settings'))
        .map((screen) => {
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
                    p.name !== 'Locked_mc' &&
                    (overPause ||
                      (layout.origin.x + p.x + p.bounds.x * p.scaleX < VISIBLE_AREA.width &&
                        layout.origin.x + p.x + (p.bounds.x + p.bounds.width) * p.scaleX > 0 &&
                        layout.origin.y + p.y + p.bounds.y * p.scaleY < VISIBLE_AREA.height &&
                        layout.origin.y + p.y + (p.bounds.y + p.bounds.height) * p.scaleY > 0)),
                )
                .map((piece) => {
                  const row = SETTING_ROWS.find((r) => r.name === piece.name);
                  const position = overPause
                    ? (screen === 'settings' ? motion.settings : motion.hotkeys)[piece.name]
                    : piece;
                  const id = `${screen}:${piece.name}`;
                  const volume = screen === 'settings' ? volumeAt(layout, piece) : null;
                  const slider = volume ? (
                    <VolumeSlider
                      name={volume.name}
                      volume={settings[volume.key]}
                      style={volume.style}
                      onChoose={(value) => onChange({ ...settings, [volume.key]: value })}
                    />
                  ) : null;
                  const children = piece.children.length
                    ? piece.children.map((p) => (
                        <span key={p.name}>{renderLeaf(p, screen, row)}</span>
                      ))
                    : renderLeaf({ ...piece, x: 0, y: 0 }, screen);
                  return (
                    <div
                      key={id}
                      className="settings-piece"
                      data-settings-piece={id}
                      ref={(node) => {
                        if (node) nodes.current.set(id, node);
                        else nodes.current.delete(id);
                      }}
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
            setBinding(null);
            setDraft((old) => ({
              ...old,
              ...Object.fromEntries(HOTKEYS.map(([key]) => [key, DEFAULT_SETTINGS[key]])),
            }));
          }}
        >
          Restore defaults
        </button>
      ) : null}
    </div>
  );
  return embedded ? (
    content
  ) : (
    <Dialog
      title="Settings"
      onClose={back}
      active={active}
      className="stage-dialog settings-screen authored-settings"
    >
      {content}
    </Dialog>
  );
}
