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
import { listenForPadButton } from '@/game/services/gamepad-device';
import {
  SETTINGS_SCREEN,
  SETTING_ROWS,
  VOLUME_ROWS,
  HOTKEYS,
  SettingsMotion,
  bindHotkey,
  bindPadButton,
  bindingsOf,
  changeSetting,
  leaveBindings,
  padSetting,
  refusedBinding,
  type Hotkey,
  type SettingsElement,
  type SettingsLayout,
} from '@/game/core/settings-screen';
import { hotkeyLabel, mouseCode, validHotkey } from '@/game/core/hotkeys';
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

/** One box of the list: an action's key, or with `pad` its gamepad button. */
type Box = { action: Hotkey; pad: boolean };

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
  waiting: Box | null;
  refusal: (Box & { message: string }) | null;
  onSelect: (box: Box) => void;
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

/**
 * Where a piece of the settings screen carries a volume slider: the room of the row's two authored
 * buttons. The pause screen groups a row's buttons in one piece; the menu has them as two pieces,
 * and the slider goes with the later one.
 */
function volumeAt(layout: SettingsLayout, piece: SettingsElement) {
  const grouped = piece.children.length > 0;
  for (const volume of VOLUME_ROWS) {
    const places = (grouped ? piece.children : layout.pieces).filter((p) =>
      volume.places.some((name) => name === p.name),
    );
    if (places.length < 2 || (!grouped && places[1].name !== piece.name)) continue;
    const origin = grouped ? { x: 0, y: 0 } : piece;
    const left = Math.min(...places.map((p) => p.x + p.bounds.x * p.scaleX)),
      right = Math.max(...places.map((p) => p.x + (p.bounds.x + p.bounds.width) * p.scaleX)),
      top = places[0].y + places[0].bounds.y * places[0].scaleY;
    return {
      ...volume,
      style: {
        left: left - origin.x,
        top: top - origin.y,
        width: right - left,
        height: places[0].bounds.height * places[0].scaleY,
      },
    };
  }
  return null;
}

/**
 * The player's tank stays in the middle of the view behind the pause screen's settings, right where
 * the authored Music row is: that row stands this much higher there, and the tank shows between
 * the two sliders. Enough at the default draw sizes, on a desktop and on a phone.
 */
const PAUSE_MUSIC_RAISE = 26;

/** A volume in percent; zero is off. It applies as the thumb moves. */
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
  onAccount,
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
  /** Opens the account dialog (log in, log out). Left out where the settings have no account. */
  onAccount?: () => void;
}) {
  const [binding, setBinding] = useState<Box | null>(null),
    [hotkeys, setHotkeys] = useState(false),
    [draft, setDraft] = useState(settings),
    [refusal, setRefusal] = useState<(Box & { message: string }) | null>(null);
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
    const abort = new AbortController();
    const options = { capture: true, signal: abort.signal };
    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const { action, pad } = binding;
    const bind = (code: string) => {
      const { settings: next, holder } = (pad ? bindPadButton : bindHotkey)(draft, action, code);
      setDraft(next);
      setRefusal(holder && { action: holder, pad, message: refusedBinding(code, holder, action) });
    };
    window.addEventListener(
      'keydown',
      (event) => {
        swallow(event);
        // Escape stops the choosing and leaves the binding as it was.
        if (event.key === 'Escape' || event.code === 'Escape') {
          setBinding(null);
          setRefusal(null);
        } else if (!pad && validHotkey(event.code)) bind(event.code);
      },
      options,
    );
    // A gamepad box takes only pad buttons: the mouse goes on working the screen.
    if (pad) {
      const stop = listenForPadButton(bind);
      return () => {
        abort.abort();
        stop();
      };
    }
    // The left button still works the screen: it is bound only on the box that is waiting.
    window.addEventListener(
      'mousedown',
      (event) => {
        const waiting = (event.target as HTMLElement).closest(`[data-binding="${action}"]`);
        if (event.button === 0 && !waiting) return;
        swallow(event);
        if (validHotkey(mouseCode(event.button))) bind(mouseCode(event.button));
      },
      options,
    );
    // No context menu and no going back a page while a button is being chosen.
    window.addEventListener('contextmenu', swallow, options);
    window.addEventListener(
      'mouseup',
      (event) => {
        if (event.button > 0) swallow(event);
      },
      options,
    );
    return () => abort.abort();
  }, [active, hotkeys, binding, draft]);
  const openHotkeys = () => {
    setDraft(settings);
    setBinding(null);
    setRefusal(null);
    setHotkeys(true);
    motion.returning = false;
  };
  const leaveHotkeys = (save: boolean) => {
    const kept = leaveBindings(settings, draft, save);
    setBinding(null);
    setRefusal(null);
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
  const choose = (key: (typeof SETTING_ROWS)[number]['key'], value: boolean) => {
    onChange(
      changeSetting(settings, key, value),
      key === 'shake' ? 'shake' : key === 'efficient' ? 'efficiency' : undefined,
    );
  };
  const layouts = overPause ? SETTINGS_SCREEN.pause : SETTINGS_SCREEN.menu;
  // The settings page's back orb, which the hot keys page takes the place and look of.
  const backOrb = layouts.settings.pieces.find(
    (p) => p.name === (overPause ? 'btnBack_mc' : 'back_btn'),
  )!;
  const cancelAt = {
    left: layouts.settings.origin.x + backOrb.x + backOrb.bounds.x - BINDINGS_AT.x,
    top: layouts.settings.origin.y + backOrb.y + backOrb.bounds.y - BINDINGS_AT.y,
    width: backOrb.bounds.width,
    height: backOrb.bounds.height,
  };
  const select = (box: Box) => {
    if (box.action === binding?.action && box.pad === binding.pad) return;
    setBinding(box);
    setRefusal(null);
  };
  const renderLeaf = (
    p: Leaf,
    screen: 'settings' | 'hotkeys',
    row?: (typeof SETTING_ROWS)[number],
  ) => {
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
    if (p.field) return null;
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
                    // The first row stays, as the place of the binding list; the rest are gone.
                    (screen !== 'hotkeys' ||
                      p.name.toLowerCase() === 'up_mc' ||
                      !(authoredRow.test(p.name) || authoredRowCopy(p))) &&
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
                  const children =
                    screen === 'hotkeys' && piece.name.toLowerCase() === 'up_mc' ? (
                      <BindingList
                        bindings={draft}
                        waiting={binding}
                        refusal={refusal}
                        onSelect={select}
                        onSwap={() => {
                          setBinding(null);
                          setRefusal(null);
                          setDraft((old) => ({ ...old, swapSticks: !old.swapSticks }));
                        }}
                        onAssist={() => {
                          setBinding(null);
                          setRefusal(null);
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
                      // `top`, not the transform: the pause screen's motion writes the transform.
                      style={{
                        transform: `translate(${position.x}px,${position.y}px)`,
                        top:
                          overPause && piece.name === 'Music_mc' ? -PAUSE_MUSIC_RAISE : undefined,
                      }}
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
      {active && !hotkeys && onAccount ? (
        <button type="button" className="editor-pill settings-account" onClick={onAccount}>
          Account
        </button>
      ) : null}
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
            setRefusal(null);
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
