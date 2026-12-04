import { boxToVisible, viewGeometry, type ViewGeometry } from '../core/view-geometry';
import type { Settings, Vec } from '../core/types';
import type { DeviceAction, DeviceInput, InputDevice } from './input-device';

/**
 * How far from its centre, as a share of a full push, a pushed stick counts as resting again, and
 * how far a resting stick must go to count as pushed. Apart, so that a worn stick wobbling about
 * either edge changes nothing more than once. Starting values, not confirmed; to be tuned in the
 * test arena.
 */
export const STICK_DEAD_ZONE = 0.2;
export const STICK_PUSH_ZONE = 0.3;
/**
 * How far from the tank a stick aims, in simulation pixels, however far it is pushed (the fixed
 * distance is decided, the number is a starting value, not confirmed; to be tuned in the arena).
 */
export const STICK_AIM_DISTANCE = 100;
/** How far a stick held outside the dead zone must move to count as used again. */
const STICK_MOVED = 0.1;
/** How much nearer its centre a stick may read than a moment ago and still not be on its way back. */
const STICK_NOISE = 0.02;

/**
 * The fixed button layout, as indexes of the Gamepad API's "standard" mapping. Rebinding comes
 * with the settings screen (S5b).
 */
export const GAMEPAD_BUTTONS = {
  /** Right trigger. */
  fire: 7,
  /** Left trigger. */
  secondary: 6,
  /** Start / Options / Menu. */
  pause: 9,
  /** Right bumper. */
  lock: 5,
  /** Back / Share / View. */
  map: 8,
} as const;
type Button = keyof typeof GAMEPAD_BUTTONS;
const BUTTONS = Object.keys(GAMEPAD_BUTTONS) as Button[];

/** What the player holds on the pad. A resting stick is null. */
type Reading = Record<Button, boolean> & { left: Vec | null; right: Vec | null };
const REST: Reading = {
  left: null,
  right: null,
  fire: false,
  secondary: false,
  pause: false,
  lock: false,
  map: false,
};

export interface GamepadOptions {
  /** The pads the browser knows of; by default `navigator.getGamepads()`. */
  pads?: () => ArrayLike<Gamepad | null>;
  /** True while a dialog is open over the game: the action buttons then do nothing. */
  blocked?: () => boolean;
  /**
   * The pause button while a dialog is open: it closes the pause menu. The pad drives nothing
   * else in a menu (decided by the maintainer on 2026-12-04).
   */
  closePause?: () => void;
}

/** None where there is no Gamepad API, or the page may not use it. */
function browserPads(): ArrayLike<Gamepad | null> {
  try {
    return globalThis.navigator?.getGamepads?.() ?? [];
  } catch {
    return [];
  }
}

const length = ({ x, y }: Vec) => Math.hypot(x, y);

/** Tells when one stick was pushed or turned; a stick let go and springing back is not used. */
class StickUse {
  /** Where it was when last used, and how far out at the previous reading. */
  private from: Vec | null = null;
  private reach = 0;
  used(stick: Vec | null) {
    if (!stick) {
      this.from = null;
      return false;
    }
    const reach = length(stick),
      used =
        !this.from ||
        (reach >= this.reach - STICK_NOISE &&
          length({ x: stick.x - this.from.x, y: stick.y - this.from.y }) > STICK_MOVED);
    if (used) this.from = stick;
    this.reach = reach;
    return used;
  }
}

/**
 * One gamepad, read once per step: the first connected pad the browser gives the "standard"
 * mapping (on any other the axes and buttons mean something else, and a resting trigger could
 * read as a pushed stick). The left stick moves, the right stick aims, the triggers fire.
 */
export class GamepadDevice implements InputDevice {
  /** What counted at the previous reading. */
  private last = REST;
  /** Held through a release: it counts as resting until it has been let go. */
  private muted = new Set<keyof Reading>();
  private pad: number | null = null;
  /** The sticks, left and right, that are out of rest, muted or not. */
  private pushed = [false, false];
  private leftUse = new StickUse();
  private rightUse = new StickUse();
  private abort = new AbortController();
  private pads: () => ArrayLike<Gamepad | null>;
  private blocked: () => boolean;
  private closePause: () => void;
  constructor(
    private emit: (action: DeviceAction) => void,
    { pads = browserPads, blocked = () => false, closePause = () => {} }: GamepadOptions = {},
  ) {
    this.pads = pads;
    this.blocked = blocked;
    this.closePause = closePause;
    // Focus loss clears input; the keyboard device asks for the pause.
    const signal = this.abort.signal;
    window.addEventListener('blur', () => this.release(), { signal });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.release();
      },
      { signal },
    );
  }
  private find() {
    return Array.from(this.pads()).find((pad) => pad?.connected && pad.mapping === 'standard');
  }
  private read(pad: Gamepad): Reading {
    const stick = (side: 0 | 1) => {
      const at = { x: pad.axes[side * 2] ?? 0, y: pad.axes[side * 2 + 1] ?? 0 };
      this.pushed[side] = length(at) > (this.pushed[side] ? STICK_DEAD_ZONE : STICK_PUSH_ZONE);
      return this.pushed[side] ? at : null;
    };
    const reading = { ...REST, left: stick(0), right: stick(1) };
    for (const button of BUTTONS)
      reading[button] = pad.buttons[GAMEPAD_BUTTONS[button]]?.pressed ?? false;
    for (const control of this.muted)
      if (!reading[control]) this.muted.delete(control);
      else Object.assign(reading, { [control]: REST[control] });
    return reading;
  }
  /** The pad is gone: everything it held is let go. */
  private disconnect() {
    const firing = this.last.fire;
    this.pad = null;
    this.last = REST;
    this.muted.clear();
    this.pushed = [false, false];
    this.leftUse.used(null);
    this.rightUse.used(null);
    if (firing) this.emit('release-fire');
  }
  /** Reads the pad and remembers what it holds. */
  private take() {
    const pad = this.find();
    if (this.pad !== null && pad?.index !== this.pad) this.disconnect();
    this.pad = pad?.index ?? null;
    const now = pad ? this.read(pad) : REST,
      before = this.last;
    // Both sticks are looked at in every reading, so each knows where it was.
    const sticks = [this.leftUse.used(now.left), this.rightUse.used(now.right)];
    const pressed = (button: Button) => now[button] && !before[button];
    this.last = now;
    return { now, before, pressed, used: sticks.includes(true) || BUTTONS.some(pressed) };
  }
  watch() {
    this.take();
  }
  poll(_settings: Settings, view: ViewGeometry = viewGeometry()): DeviceInput {
    const { now, before, pressed, used } = this.take();
    const input: DeviceInput = {
      move: this.movement(now.left),
      held: { x: false, y: false },
      fire: now.fire,
      secondary: now.secondary,
      aim: this.aim(now.right, view),
      used,
    };
    if (now.right) input.teleport = this.teleport(now.right, view);
    // The actions leave last: a pause releases this device while it is still being polled.
    // The page is asked about dialogs only when a button was pressed.
    const actions = (['lock', 'map', 'pause'] as const).filter(pressed);
    if (actions.length) {
      if (!this.blocked()) for (const action of actions) this.emit(action);
      else if (actions.includes('pause')) this.closePause();
    }
    if (before.fire && !now.fire) this.emit('release-fire');
    return input;
  }
  /** A stick only gives a direction: any push is full speed (decided on 2026-12-04). */
  private movement(stick: Vec | null): Vec {
    if (!stick) return { x: 0, y: 0 };
    const pushed = length(stick);
    return { x: stick.x / pushed || 0, y: stick.y / pushed || 0 };
  }
  /** A point at the fixed distance from the tank, which stands at the box's centre. */
  private aim(stick: Vec | null, view: ViewGeometry): Vec | null {
    if (!stick) return null;
    const scale = STICK_AIM_DISTANCE / length(stick);
    return boxToVisible(view, {
      x: view.box.cx + stick.x * scale,
      y: view.box.cy + stick.y * scale,
    });
  }
  /**
   * How far the aim stick is pushed is how far a teleport goes: a full push reaches the edge of the
   * visible view in the stick's direction (decided on 2026-12-04), half a push half of the way.
   */
  private teleport(stick: Vec, view: ViewGeometry): Vec {
    const pushed = length(stick),
      x = stick.x / pushed,
      y = stick.y / pushed,
      tank = boxToVisible(view, { x: view.box.cx, y: view.box.cy }),
      // From the tank to the view's edge that way, in pixels of the visible area.
      edge = Math.min(
        x ? (x > 0 ? view.visible.width - tank.x : -tank.x) / x : Infinity,
        y ? (y > 0 ? view.visible.height - tank.y : -tank.y) / y : Infinity,
      ),
      reach = Math.min(1, pushed) * edge;
    return { x: tank.x + x * reach, y: tank.y + y * reach };
  }
  release(stopFire = true) {
    for (const control of Object.keys(this.last) as (keyof Reading)[])
      if (this.last[control]) this.muted.add(control);
    this.last = REST;
    if (stopFire) this.emit('release-fire');
  }
  dispose() {
    this.release();
    this.abort.abort();
  }
}
