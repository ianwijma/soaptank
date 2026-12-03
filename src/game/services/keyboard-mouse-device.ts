import { screenToVisible, viewGeometry, type ViewGeometry } from '../core/view-geometry';
import { canonicalHotkey, hotkeyDirections } from '../core/hotkeys';
import type { Settings } from '../core/types';
import type { DeviceAction, DeviceInput, InputDevice } from './input-device';

/** The keyboard and the mouse (pointer on the stage). */
export class KeyboardMouseDevice implements InputDevice {
  private keys = new Set<string>();
  private fire = false;
  private secondary = false;
  private lockHeld = false;
  /** Where the pointer is, in client pixels; null until it has moved. */
  private pointer: { x: number; y: number } | null = null;
  private abort = new AbortController();
  /**
   * `host` takes the events. `area` is the element that shows the visible area, whose screen
   * rectangle the pointer is measured in; it is the host unless the picture reaches beyond it (the
   * game canvas covers the window, the host is only the simulation box).
   */
  constructor(
    host: HTMLElement,
    settings: () => Settings,
    private emit: (action: DeviceAction) => void,
    private area: () => HTMLElement = () => host,
  ) {
    const signal = this.abort.signal;
    host.addEventListener(
      'pointermove',
      (e) => {
        this.pointer = { x: e.clientX, y: e.clientY };
      },
      { signal },
    );
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (
          e.button !== 0 ||
          (e.target as HTMLElement).closest('button,input,select,textarea,[role="dialog"]')
        )
          return;
        this.fire = true;
        host.focus({ preventScroll: true });
        host.setPointerCapture(e.pointerId);
      },
      { signal },
    );
    host.addEventListener(
      'pointerup',
      () => {
        this.fire = false;
        emit('release-fire');
      },
      { signal },
    );
    host.addEventListener('pointercancel', () => this.release(), { signal });
    window.addEventListener(
      'keydown',
      (e) => {
        if ((e.target as HTMLElement).closest('input,select,textarea')) return;
        const stage = host.closest('.site-shell') ?? host.closest('.stage-space') ?? host;
        if (stage.querySelector('[role="dialog"],.creator.over-game')) return;
        if (!stage.contains(document.activeElement) && document.activeElement !== document.body)
          return;
        const code = canonicalHotkey(e.code);
        const bindings = settings();
        if (
          code === 'Space' ||
          code.startsWith('Arrow') ||
          [bindings.h1, bindings.h2, bindings.h3, bindings.h4, bindings.h5, bindings.h6].includes(
            code,
          )
        )
          e.preventDefault();
        this.keys.add(code);
        if (!e.repeat && (code === settings().h5 || code === 'Escape')) {
          e.preventDefault();
          emit('pause');
        }
      },
      { signal },
    );
    window.addEventListener('keyup', (e) => this.keys.delete(canonicalHotkey(e.code)), { signal });
    window.addEventListener(
      'blur',
      () => {
        this.release();
        emit('pause');
      },
      { signal },
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) {
          this.release();
          emit('pause');
        }
      },
      { signal },
    );
  }
  poll(s: Settings, view: ViewGeometry = viewGeometry()): DeviceInput {
    const held = this.keys.has(s.h6),
      activate = held && !this.lockHeld;
    this.lockHeld = held;
    if (activate) this.emit('lock');
    if (!this.keys.has('Space')) this.secondary = false;
    else if (s.h3 !== 'Space' && s.h4 !== 'Space') this.secondary = true;
    // Main can move under a stationary pointer during shake; mouseX/Y
    // resolve against its current transform on every stage frame.
    let aim: DeviceInput['aim'] = null;
    if (this.pointer) {
      aim = screenToVisible(view, this.area().getBoundingClientRect(), this.pointer);
    }
    return { ...hotkeyDirections(this.keys, s), fire: this.fire, secondary: this.secondary, aim };
  }
  release(stopFire = true) {
    this.keys.clear();
    this.fire = false;
    this.secondary = false;
    this.lockHeld = false;
    if (stopFire) this.emit('release-fire');
  }
  dispose() {
    this.release();
    this.abort.abort();
  }
}
