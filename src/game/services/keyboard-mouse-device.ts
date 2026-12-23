import { screenToVisible, viewGeometry, type ViewGeometry } from '../core/view-geometry';
import { canonicalHotkey, hotkeyMovement, mouseButtonBit, mouseCode } from '../core/hotkeys';
import type { Settings } from '../core/types';
import type { DeviceAction, DeviceInput, InputDevice } from './input-device';

/** Every binding of the settings, whichever action it belongs to. */
const bound = (s: Settings) => [s.h1, s.h2, s.h3, s.h4, s.h5, s.h6, s.h7, s.h8, s.h9];

/** What of the page holds the game and what lies over it. */
const stageOf = (host: HTMLElement) =>
  host.closest('.site-shell') ?? host.closest('.stage-space') ?? host;
/** True while the crash pop-up or its form is up. They stand beside the game's page part. */
export const coveredByCrash = (host: HTMLElement) =>
  !!host.ownerDocument?.querySelector('.crash-host [role="dialog"]');
/**
 * True while a dialog or the editor (opened over a run) lies over the game: its keys and buttons
 * do nothing then.
 */
export const coveredByDialog = (host: HTMLElement) =>
  !!stageOf(host).querySelector('[role="dialog"],.editor-screen') || coveredByCrash(host);

/**
 * The keyboard and the mouse (pointer on the stage). A held mouse button counts as a held key
 * named `Mouse0`..`Mouse4`, so every action can be bound to either. Touch pointers are not a mouse:
 * `TouchDevice` takes them.
 */
export class KeyboardMouseDevice implements InputDevice {
  private keys = new Set<string>();
  private secondary = false;
  private lockHeld = false;
  /** A press or a pointer movement that no poll has reported yet. */
  private used = false;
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
    private settings: () => Settings,
    private emit: (action: DeviceAction) => void,
    private area: () => HTMLElement = () => host,
  ) {
    const signal = this.abort.signal;
    const pressButton = (button: number, pointerId: number) => {
      const code = mouseCode(button);
      if (!bound(settings()).includes(code)) return;
      this.used = true;
      host.focus({ preventScroll: true });
      host.setPointerCapture(pointerId);
      this.press(code, false);
    };
    host.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'touch') return;
        if (this.pointer?.x !== e.clientX || this.pointer.y !== e.clientY) this.used = true;
        this.pointer = { x: e.clientX, y: e.clientY };
        // A second button pressed or let go while another is held arrives as a pointermove.
        if (!(e.button >= 0)) return;
        if (e.buttons & mouseButtonBit(e.button)) pressButton(e.button, e.pointerId);
        else this.lift(mouseCode(e.button));
      },
      { signal },
    );
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch') return;
        if ((e.target as HTMLElement).closest('button,input,select,textarea,[role="dialog"]'))
          return;
        pressButton(e.button, e.pointerId);
      },
      { signal },
    );
    host.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerType === 'touch') return;
        // The last button is up.
        for (const code of this.keys) if (code.startsWith('Mouse')) this.keys.delete(code);
        if (settings().h7.startsWith('Mouse')) emit('release-fire');
      },
      { signal },
    );
    host.addEventListener(
      'pointercancel',
      (e) => {
        if (e.pointerType !== 'touch') this.release();
      },
      { signal },
    );
    // What the browser would do with a button the game uses (the context menu, autoscroll, going
    // back a page) is suppressed in the game, the HUD and the pause panel included.
    const stage = () => stageOf(host);
    /** Whether the browser's own action was suppressed. */
    const suppress = (button: number) => (e: Event) => {
      const target = e.target as HTMLElement;
      if (!stage().contains(target) || target.closest('input,textarea')) return false;
      if (!bound(settings()).includes(mouseCode(button))) return false;
      e.preventDefault();
      return true;
    };
    const inside = (rect: DOMRect, e: MouseEvent) =>
      e.clientX >= rect.left &&
      e.clientX < rect.left + rect.width &&
      e.clientY >= rect.top &&
      e.clientY < rect.top + rect.height;
    // `GameShell` cancels every context menu on the document (the picture around the 550x450 stage
    // included). A right-click over the game belongs to the game, whatever it is bound to, so it is
    // always cancelled and never lets go of what is held (the game canvas covers the whole window,
    // beyond the stage box).
    window.addEventListener(
      'contextmenu',
      (e) => {
        const target = e.target as HTMLElement;
        const overGame =
          !target.closest('input,textarea') &&
          (host.contains(target) ||
            inside(this.area().getBoundingClientRect(), e) ||
            inside((host.closest('.stage-space') ?? host).getBoundingClientRect(), e));
        if (overGame) return e.preventDefault();
        // A menu that really opens (Shift + right-click in Firefox sends no event at all, so this
        // is a menu the page did not cancel) takes the releases of whatever is held: let go of it
        // all now, or the fire (or a direction) would stay on.
        if (!e.defaultPrevented) this.release();
      },
      { signal },
    );
    for (const type of ['mousedown', 'mouseup'] as const)
      window.addEventListener(
        type,
        (e) => {
          if (e.button > 0) suppress(e.button)(e);
        },
        { signal },
      );
    window.addEventListener(
      'keydown',
      (e) => {
        // Also the buttons of a run that will not start: Space and Enter press them.
        if ((e.target as HTMLElement).closest('input,select,textarea,.run-start')) return;
        const within = stage();
        if (coveredByDialog(host)) return;
        if (!within.contains(document.activeElement) && document.activeElement !== document.body)
          return;
        const code = canonicalHotkey(e.code);
        // A key without a code would match the actions that have no key.
        if (!code) return;
        if (code === 'Space' || code.startsWith('Arrow') || bound(settings()).includes(code))
          e.preventDefault();
        // The auto-repeat of a key already held is no new press. After a release it is.
        if (!this.keys.has(code)) this.used = true;
        if (code === 'Escape' && !e.repeat) e.preventDefault();
        this.press(code, e.repeat);
      },
      { signal },
    );
    window.addEventListener('keyup', (e) => this.lift(canonicalHotkey(e.code)), { signal });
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
  /** A key or button goes down. */
  private press(code: string, repeat: boolean) {
    const s = this.settings();
    const started = !repeat && !this.keys.has(code);
    this.keys.add(code);
    if (!repeat && (code === s.h5 || code === 'Escape')) this.emit('pause');
    else if (started && code === s.h9) this.emit('map');
  }
  private lift(code: string) {
    if (this.keys.delete(code) && code === this.settings().h7) this.emit('release-fire');
  }
  poll(s: Settings, view: ViewGeometry = viewGeometry()): DeviceInput {
    const held = this.keys.has(s.h6),
      activate = held && !this.lockHeld;
    this.lockHeld = held;
    if (activate) this.emit('lock');
    if (!this.keys.has(s.h8)) this.secondary = false;
    else if (s.h3 !== s.h8 && s.h4 !== s.h8) this.secondary = true;
    // Main can move under a stationary pointer during shake; mouseX/Y
    // resolve against its current transform on every stage frame.
    let aim: DeviceInput['aim'] = null;
    if (this.pointer) {
      aim = screenToVisible(view, this.area().getBoundingClientRect(), this.pointer);
    }
    const used = this.used;
    this.used = false;
    const movement = hotkeyMovement(this.keys, s);
    const fire = this.keys.has(s.h7);
    return { ...movement, fire, secondary: this.secondary, aim, used };
  }
  release(stopFire = true) {
    this.keys.clear();
    this.secondary = false;
    this.lockHeld = false;
    if (stopFire) this.emit('release-fire');
  }
  dispose() {
    this.release();
    this.abort.abort();
  }
}
