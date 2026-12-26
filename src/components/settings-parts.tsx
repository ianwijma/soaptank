'use client';
import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { VOLUME_STEPS } from '@/game/core/constants';
import { DRAW_SIZE_MAX, DRAW_SIZE_MIN, DRAW_SIZE_STEP } from '@/game/core/draw-size';
import { mouseCode, validHotkey } from '@/game/core/hotkeys';
import {
  bindHotkey,
  bindPadButton,
  refusedBinding,
  type Hotkey,
} from '@/game/core/settings-screen';
import type { Settings } from '@/game/core/types';
import { deviceDrawSize } from '@/game/services/device-draw-size';
import { listenForPadButton } from '@/game/services/gamepad-device';

/** What the menu's settings (`SettingsScreen`) and the pause screen's (`SettingsPanel`) share. */

/** One box of the list of bindings: an action's key, or with `pad` its gamepad button. */
export type BindingBox = { action: Hotkey; pad: boolean };
export type BindingRefusal = BindingBox & { message: string };

/**
 * Choosing a key or a button: while `active` the selected box waits for one, and `onBind` gets the
 * settings with it. One that another action holds is refused, with the reason. The box goes on waiting,
 * for a change of mind, until another is selected, Escape is pressed or `stop` is called.
 */
export function useBindingChoice({
  active,
  bindings,
  onBind,
}: {
  active: boolean;
  bindings: Settings;
  onBind: (next: Settings) => void;
}) {
  const [waiting, setWaiting] = useState<BindingBox | null>(null),
    [refusal, setRefusal] = useState<BindingRefusal | null>(null),
    latest = useRef({ bindings, onBind });
  useLayoutEffect(() => {
    latest.current = { bindings, onBind };
  });
  const stop = () => {
    setWaiting(null);
    setRefusal(null);
  };
  useLayoutEffect(() => {
    if (!active || !waiting) return;
    const abort = new AbortController();
    const options = { capture: true, signal: abort.signal };
    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const { action, pad } = waiting;
    const bind = (code: string) => {
      const { settings, holder } = (pad ? bindPadButton : bindHotkey)(
        latest.current.bindings,
        action,
        code,
      );
      if (!holder) latest.current.onBind(settings);
      setRefusal(holder && { action: holder, pad, message: refusedBinding(code, holder, action) });
    };
    window.addEventListener(
      'keydown',
      (event) => {
        swallow(event);
        // Escape stops the choosing and leaves the binding as it was.
        if (event.key === 'Escape' || event.code === 'Escape') {
          setWaiting(null);
          setRefusal(null);
        } else if (!pad && validHotkey(event.code)) bind(event.code);
      },
      options,
    );
    // A gamepad box takes only pad buttons: the mouse goes on working the screen.
    if (pad) {
      const stopPad = listenForPadButton(bind);
      return () => {
        abort.abort();
        stopPad();
      };
    }
    // The left button still works the screen: it is bound only on the box that is waiting.
    window.addEventListener(
      'mousedown',
      (event) => {
        const on = (event.target as HTMLElement).closest(`[data-binding="${action}"]`);
        if (event.button === 0 && !on) return;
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
  }, [active, waiting]);
  return {
    waiting,
    refusal,
    stop,
    select: (box: BindingBox) => {
      if (box.action === waiting?.action && box.pad === waiting.pad) return;
      setWaiting(box);
      setRefusal(null);
    },
  };
}

/**
 * The draw size, shown as the device's default until one is chosen. A choice rescales the whole
 * stage, so a pointer drag only moves the thumb and applies on release: over a stage that holds the
 * slider itself (pause) the track would move under the pointer and run away to an end.
 */
export function useDrawSize(chosen: number | null, onChoose: (size: number) => void) {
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
  const input = {
    'aria-label': 'Draw size',
    'aria-valuetext': `${shown}×`,
    min: DRAW_SIZE_MIN,
    max: DRAW_SIZE_MAX,
    step: DRAW_SIZE_STEP,
    value: shown,
    onPointerDown: (e) => {
      if (e.button === 0) startDrag(e.pointerId);
    },
    onBlur: release,
    onChange: (e) => {
      const value = Number(e.target.value);
      if (!drag.current) return onChoose(value);
      drag.current.value = value;
      setDragged(value);
    },
  } satisfies ComponentProps<'input'>;
  return { shown, input };
}

/** A volume slider, in percent; zero is off. It applies as the thumb moves. */
export function volumeInput(name: string, volume: number, onChoose: (volume: number) => void) {
  const percent = Math.round(volume * 100);
  return {
    percent,
    input: {
      'aria-label': name,
      'aria-valuetext': `${percent}%`,
      min: 0,
      max: 100,
      step: 100 / VOLUME_STEPS,
      value: percent,
      onChange: (e) => onChoose(Number(e.target.value) / 100),
    } satisfies ComponentProps<'input'>,
  };
}
