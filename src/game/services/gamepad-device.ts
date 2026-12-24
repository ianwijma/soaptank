import {
  boxToVisible,
  teleportPoint,
  viewGeometry,
  type ViewGeometry,
} from '../core/view-geometry';
import { padButton, padCode, validPadCode } from '../core/hotkeys';
import { movementFrom } from '../core/movement';
import { HOTKEYS, padSetting, type Hotkey } from '../core/settings-screen';
import type { Movement, Settings, Vec } from '../core/types';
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

/** What the player holds on the pad: buttons by their standard index, a resting stick null. */
interface Reading {
  left: Vec | null;
  right: Vec | null;
  buttons: ReadonlySet<number>;
}
const REST: Reading = { left: null, right: null, buttons: new Set() };

/** The buttons the settings bind to the four directions: they steer, and do nothing else. */
const movementButtons = (settings: Settings) =>
  (['h1', 'h2', 'h3', 'h4'] as const).flatMap(
    (action) => padButton(settings[padSetting(action)]) ?? [],
  );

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
  /** True while the pause button does nothing either: the crash pop-up is up. */
  silenced?: () => boolean;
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

/** The first connected pad with the "standard" mapping, the one that is read. */
const standardPad = (pads: ArrayLike<Gamepad | null>) =>
  Array.from(pads).find((pad) => pad?.connected && pad.mapping === 'standard');

/** The standard indexes of the buttons the pad reports pressed. */
const pressedButtons = (pad: Gamepad | null | undefined) =>
  new Set(pad?.buttons.flatMap((button, index) => (button.pressed ? [index] : [])));

/**
 * Waits for buttons pressed on the pad, for the settings screen; returns what stops it. A button
 * already held when the waiting starts counts only after it has been let go.
 */
export function listenForPadButton(
  onButton: (code: string) => void,
  pads: () => ArrayLike<Gamepad | null> = browserPads,
  schedule: (look: () => void) => number = (look) => requestAnimationFrame(look),
  cancel: (frame: number) => void = (frame) => cancelAnimationFrame(frame),
) {
  let before: Set<number> | undefined,
    frame = 0;
  const look = () => {
    const now = pressedButtons(standardPad(pads())),
      pressed = before && [...now].find((button) => !before!.has(button));
    before = now;
    // Asked for first, so that what hears of the button can still stop the waiting.
    frame = schedule(look);
    if (pressed !== undefined && validPadCode(padCode(pressed))) onButton(padCode(pressed));
  };
  look();
  return () => cancel(frame);
}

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
  /** Takes where the stick is now as where it was last used. */
  settle(stick: Vec | null) {
    this.from = stick;
  }
}

/**
 * One gamepad, read once per step: the first connected pad the browser gives the "standard"
 * mapping (on any other the axes and buttons mean something else, and a resting trigger could
 * read as a pushed stick). The left stick moves, the right stick aims, and every action has the
 * button the settings bind to it (the triggers fire by default).
 */
export class GamepadDevice implements InputDevice {
  readonly stickAim = true;
  /** What counted at the previous reading. */
  private last = REST;
  /** Held through a release: it counts as resting until it has been let go. */
  private muted = new Set<'left' | 'right' | number>();
  /**
   * Sticks pushed and buttons pressed in frames without a step, and held ever since: the next
   * `poll` counts a stick or a movement button among them as used.
   */
  private unpolled = new Set<'left' | 'right' | number>();
  /**
   * Sticks, left and right, pushed out of rest in a frame without a step: until the next `poll`
   * they are pushed only while beyond the push zone, so a wobble that is over does not steer.
   */
  private fresh = [false, false];
  /** The primary fire button was held at the latest poll. */
  private firing = false;
  /** What steps slow motion left out saw, for the next real one: new presses, and fire let go. */
  private later: DeviceAction[] = [];
  private letGo = false;
  private pad: number | null = null;
  /** The sticks, left and right, that are out of rest, muted or not. */
  private pushed = [false, false];
  private leftUse = new StickUse();
  private rightUse = new StickUse();
  private abort = new AbortController();
  private pads: () => ArrayLike<Gamepad | null>;
  private blocked: () => boolean;
  private closePause: () => void;
  private silenced: () => boolean;
  constructor(
    private emit: (action: DeviceAction) => void,
    {
      pads = browserPads,
      blocked = () => false,
      closePause = () => {},
      silenced = () => false,
    }: GamepadOptions = {},
  ) {
    this.pads = pads;
    this.blocked = blocked;
    this.closePause = closePause;
    this.silenced = silenced;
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
  private read(pad: Gamepad): Reading {
    const stick = (side: 0 | 1) => {
      const at = { x: pad.axes[side * 2] ?? 0, y: pad.axes[side * 2 + 1] ?? 0 };
      const held = this.pushed[side] && !this.fresh[side];
      this.pushed[side] = length(at) > (held ? STICK_DEAD_ZONE : STICK_PUSH_ZONE);
      return this.pushed[side] ? at : null;
    };
    const buttons = pressedButtons(pad),
      reading = { left: stick(0), right: stick(1), buttons };
    for (const control of this.muted) {
      if (control === 'left' || control === 'right') {
        if (reading[control]) reading[control] = null;
        else this.muted.delete(control);
      } else if (!buttons.delete(control)) this.muted.delete(control);
    }
    return reading;
  }
  /** The pad is gone: everything it held is let go. */
  private disconnect() {
    const firing = this.firing;
    this.firing = false;
    this.later = [];
    this.letGo = false;
    this.pad = null;
    this.last = REST;
    this.muted.clear();
    this.unpolled.clear();
    this.fresh = [false, false];
    this.pushed = [false, false];
    this.leftUse.used(null);
    this.rightUse.used(null);
    if (firing) this.emit('release-fire');
  }
  /** Reads the pad and remembers what it holds. */
  private take() {
    const pad = standardPad(this.pads());
    if (this.pad !== null && pad?.index !== this.pad) this.disconnect();
    this.pad = pad?.index ?? null;
    const now = pad ? this.read(pad) : REST,
      before = this.last;
    // Both sticks are looked at in every reading, so each knows where it was.
    const sticks = [this.leftUse.used(now.left), this.rightUse.used(now.right)];
    this.last = now;
    for (const control of this.unpolled)
      if (!(typeof control === 'number' ? now.buttons.has(control) : now[control]))
        this.unpolled.delete(control);
    return { now, before, sticks };
  }
  watch(pause?: Settings, keep = false) {
    const { now, before, sticks } = this.take();
    if (sticks[0]) this.unpolled.add('left');
    if (sticks[1]) this.unpolled.add('right');
    if (now.left && !before.left) this.fresh[0] = true;
    if (now.right && !before.right) this.fresh[1] = true;
    for (const button of now.buttons) if (!before.buttons.has(button)) this.unpolled.add(button);
    const button = (action: Hotkey) => (pause ? padButton(pause[padSetting(action)]) : null);
    const pressed = (action: Hotkey) => {
      const index = button(action);
      return index !== null && now.buttons.has(index) && !before.buttons.has(index);
    };
    if (keep && pause) {
      // The run goes on at the next real step: what happened now is for it.
      if (pressed('h6')) this.later.push('lock');
      if (pressed('h9')) this.later.push('map');
      const fire = button('h7');
      if (this.firing && fire !== null && !now.buttons.has(fire)) this.letGo = true;
    } else {
      // No step fires during these frames: a pad gone now has no fire for a disconnect to stop.
      this.firing = false;
      this.later = [];
      this.letGo = false;
    }
    if (pressed('h5')) this.act(['pause']);
  }
  /** The actions of the buttons pressed anew; over a dialog only pause, which closes the menu. */
  private act(actions: readonly DeviceAction[]) {
    if (!this.blocked()) for (const action of actions) this.emit(action);
    else if (actions.includes('pause') && !this.silenced()) this.closePause();
  }
  poll(settings: Settings, view: ViewGeometry = viewGeometry()): DeviceInput {
    const { now, before, sticks } = this.take();
    // Read from the buttons themselves, so that one held while the bindings change is no press.
    const has = (reading: Reading, action: Hotkey) => {
      const button = padButton(settings[padSetting(action)]);
      return button !== null && reading.buttons.has(button);
    };
    const held = (action: Hotkey) => has(now, action),
      pressed = (action: Hotkey) => held(action) && !has(before, action);
    // A stick, moved now or in a frame without a step, takes over only while it is beyond the push
    // zone at the step itself. A push that is over is forgotten, so that where the stick settled is
    // no use at a later step either.
    const there = (side: 'left' | 'right', moved: boolean) => {
      const stick = now[side];
      if (!stick || !(moved || this.unpolled.has(side))) return false;
      if (length(stick) > STICK_PUSH_ZONE) return true;
      (side === 'left' ? this.leftUse : this.rightUse).settle(stick);
      return false;
    };
    const taken = [there('left', sticks[0]), there('right', sticks[1])];
    const used =
      HOTKEYS.some(([action]) => pressed(action)) ||
      taken.includes(true) ||
      movementButtons(settings).some((button) => this.unpolled.has(button));
    this.unpolled.clear();
    this.fresh = [false, false];
    this.firing = held('h7');
    const input: DeviceInput = {
      ...this.movement(now.left, held),
      fire: held('h7'),
      secondary: held('h8'),
      aim: this.aim(now.right, view),
      used,
    };
    // How far the aim stick is pushed is how far a teleport goes.
    if (now.right) input.teleport = teleportPoint(view, now.right);
    // The actions leave last: a pause releases this device while it is still being polled.
    // The page is asked about dialogs only when a button was pressed.
    const actions = [
      ...this.later,
      ...(
        [
          ['h6', 'lock'],
          ['h9', 'map'],
          ['h5', 'pause'],
        ] as const
      ).flatMap(([key, action]) => (pressed(key) ? [action] : [])),
    ];
    const letGo = this.letGo || (has(before, 'h7') && !held('h7'));
    this.later = [];
    this.letGo = false;
    if (actions.length) this.act(actions);
    if (letGo) this.emit('release-fire');
    return input;
  }
  /**
   * A stick only gives a direction: any push is full speed (decided on 2026-12-04). With the left
   * stick at rest, buttons bound to the four directions move like keys.
   */
  private movement(stick: Vec | null, held: (action: Hotkey) => boolean): Movement {
    if (!stick)
      return movementFrom({
        up: held('h1'),
        down: held('h2'),
        left: held('h3'),
        right: held('h4'),
      });
    const pushed = length(stick);
    return {
      move: { x: stick.x / pushed || 0, y: stick.y / pushed || 0 },
      held: { x: false, y: false },
    };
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
  release(stopFire = true, hold?: Settings) {
    // A hold of the run keeps what only steers: the sticks, and the movement buttons, as a key
    // held on the keyboard steers again with its repeat.
    const { left, right, buttons } = this.last,
      steering = new Set(hold ? movementButtons(hold).filter((button) => buttons.has(button)) : []);
    if (!hold) {
      if (left) this.muted.add('left');
      if (right) this.muted.add('right');
      this.unpolled.clear();
      this.fresh = [false, false];
    }
    for (const button of buttons) if (!steering.has(button)) this.muted.add(button);
    this.last = hold ? { left, right, buttons: steering } : REST;
    this.firing = false;
    this.later = [];
    this.letGo = false;
    if (stopFire) this.emit('release-fire');
  }
  dispose() {
    this.release();
    this.abort.abort();
  }
}
