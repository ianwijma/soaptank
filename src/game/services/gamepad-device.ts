import { boxToVisible, viewGeometry, type ViewGeometry } from '../core/view-geometry';
import type { Settings, Vec } from '../core/types';
import type { DeviceAction, DeviceInput, InputDevice } from './input-device';

/**
 * How far from its centre, as a share of a full push, a stick still counts as resting. A starting
 * value, not confirmed; to be tuned in the test arena.
 */
export const STICK_DEAD_ZONE = 0.2;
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

/** What the player holds on the pad. A stick inside its dead zone is null. */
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
  private leftUse = new StickUse();
  private rightUse = new StickUse();
  private abort = new AbortController();
  private pads: () => ArrayLike<Gamepad | null>;
  private blocked: () => boolean;
  constructor(
    private emit: (action: DeviceAction) => void,
    { pads = browserPads, blocked = () => false }: GamepadOptions = {},
  ) {
    this.pads = pads;
    this.blocked = blocked;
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
    const stick = (axis: number) => {
      const at = { x: pad.axes[axis] ?? 0, y: pad.axes[axis + 1] ?? 0 };
      return length(at) > STICK_DEAD_ZONE ? at : null;
    };
    const reading = { ...REST, left: stick(0), right: stick(2) };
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
    this.leftUse.used(null);
    this.rightUse.used(null);
    if (firing) this.emit('release-fire');
  }
  poll(_settings: Settings, view: ViewGeometry = viewGeometry()): DeviceInput {
    const pad = this.find();
    if (this.pad !== null && pad?.index !== this.pad) this.disconnect();
    this.pad = pad?.index ?? null;
    const now = pad ? this.read(pad) : REST,
      before = this.last;
    // Both sticks are looked at in every reading, so each knows where it was.
    const sticks = [this.leftUse.used(now.left), this.rightUse.used(now.right)];
    const pressed = (button: Button) => now[button] && !before[button];
    const input: DeviceInput = {
      move: this.movement(now.left),
      held: { x: false, y: false },
      fire: now.fire,
      secondary: now.secondary,
      aim: this.aim(now.right, view),
      used: sticks.includes(true) || BUTTONS.some(pressed),
    };
    // The actions leave last: a pause releases this device while it is still being polled.
    this.last = now;
    // The page is asked about dialogs only when a button was pressed.
    const actions = (['lock', 'map', 'pause'] as const).filter(pressed);
    if (actions.length && !this.blocked()) for (const action of actions) this.emit(action);
    if (before.fire && !now.fire) this.emit('release-fire');
    return input;
  }
  /** Analog: from nothing at the dead zone's edge to length 1 at a full push. */
  private movement(stick: Vec | null): Vec {
    if (!stick) return { x: 0, y: 0 };
    const pushed = length(stick),
      scale = Math.min(1, (pushed - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE)) / pushed;
    return { x: stick.x * scale || 0, y: stick.y * scale || 0 };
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
