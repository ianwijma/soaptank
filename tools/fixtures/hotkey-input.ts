import { GameInput } from '../../src/game/services/game-input';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Settings } from '../../src/game/core/types';

/**
 * Real DOM keyboard events and the production controller, sampled without a wall clock. The
 * bindings are duplicates that no stored profile holds any more, set here directly: the device
 * still gives them a defined meaning.
 */
export function showHotkeyInput(host: HTMLElement) {
  const surface = document.createElement('div');
  surface.tabIndex = 0;
  surface.setAttribute('role', 'application');
  surface.setAttribute('aria-label', 'Hotkey input surface');
  const mode = document.createElement('select');
  mode.setAttribute('aria-label', 'Input bindings');
  for (const name of ['duplicates', 'horizontal-space', 'vertical-space']) {
    const option = document.createElement('option');
    option.value = option.textContent = name;
    mode.appendChild(option);
  }
  const sample = document.createElement('button');
  sample.textContent = 'Sample input frame';
  const clear = document.createElement('button');
  clear.textContent = 'Clear input';
  surface.append(mode, sample, clear);
  host.appendChild(surface);
  let settings: Settings = {
      ...DEFAULT_SETTINGS,
      h1: 'ShiftLeft',
      h2: 'ShiftLeft',
      h3: 'ShiftLeft',
      h4: 'ShiftLeft',
      h5: 'Semicolon',
      h6: 'ControlLeft',
    },
    pauses = 0,
    locks = 0;
  const input = new GameInput(
    surface,
    () => settings,
    () => pauses++,
    () => locks++,
  );
  const report = () => {
    const frame = input.frame();
    host.dataset.inputProof = JSON.stringify({ ...frame, pauses, locks });
  };
  mode.onchange = () => {
    const horizontal = mode.value === 'horizontal-space';
    settings = {
      ...settings,
      h1: mode.value === 'vertical-space' ? 'Space' : 'ShiftLeft',
      h2: 'ShiftLeft',
      h3: horizontal ? 'Space' : 'ShiftLeft',
      h4: horizontal ? 'Space' : 'ShiftLeft',
    };
    surface.focus();
  };
  sample.onclick = report;
  clear.onclick = () => {
    input.clear();
    report();
  };
  report();
  surface.focus();
  return () => {
    input.dispose();
    surface.remove();
  };
}
