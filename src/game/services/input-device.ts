import type { InputFrame, Movement, Settings, Vec } from '../core/types';
import { viewGeometry, visibleToBox, type ViewGeometry } from '../core/view-geometry';

/** Something a device asks for outside the per-step record. */
export type DeviceAction = 'pause' | 'lock' | 'map' | 'release-fire';

/**
 * What one device contributes to one step. `aim` is in pixels of the visible area of the view the
 * device was polled with, before zoom; null means the device has no opinion.
 */
export interface DeviceInput extends Movement {
  fire: boolean;
  secondary: boolean;
  aim: Vec | null;
  /** Where a teleport goes if not to the aim point, measured like `aim`: see `InputFrame`. */
  teleport?: Vec;
  /**
   * The player pressed or moved something on this device since the previous poll. Letting go is
   * not a use, and neither is a value that changes without the player (an aim that a new layout
   * maps elsewhere).
   */
  used: boolean;
}

export interface InputDevice {
  /** It aims with a stick: aim assist applies to what it aims. */
  readonly stickAim?: boolean;
  /**
   * Called once per World.step, never on artwork-only frames. `view` is the view the aim is
   * measured in (the game passes the window's; the default is the 550x450 of fixtures and tests).
   */
  poll(settings: Settings, view?: ViewGeometry): DeviceInput;
  /**
   * Called instead of `poll` on a frame without a step (the upgrade and edit menus, a held run, a
   * step slow motion leaves out). A device that is read, not told by events, keeps track of what is
   * held, so that it is no new press afterwards. With `pause` (the settings, for its binding) a new
   * press of its pause button acts; it sends no other action of a press. With `keep` (a step slow
   * motion leaves out, the run going on) its other new presses, and fire let go, are kept for the
   * next `poll`.
   */
  watch?(pause?: Settings, keep?: boolean): void;
  /**
   * Focus loss, pause, GameInput.clear, or a hold of the run. With `stopFire` false the device
   * sends no release-fire action. With `hold` (the settings, for its bindings) the run is only
   * held: a device that is read may keep what steers.
   */
  release(stopFire?: boolean, hold?: Settings): void;
  dispose(): void;
}

/** Makes a device that sends its actions to `emit`. */
export type DeviceFactory = (emit: (action: DeviceAction) => void) => InputDevice;

const IDLE: DeviceInput = {
  move: { x: 0, y: 0 },
  held: { x: false, y: false },
  fire: false,
  secondary: false,
  aim: null,
  used: false,
};

/**
 * Turns the devices' contributions into the per-step input record. The most recently used device
 * takes over everything: movement, aim and fire (decided by the maintainer on 2026-12-04). When
 * several devices are used in the same step, the one in control stays; while none is in control
 * yet, the first of them in the list gets it, so the first input is not lost. The list is in a
 * fixed order: keyboard and mouse, then gamepad, then touch (also decided on 2026-12-04). While
 * the device in control has no aim, the aim stays as it was. Before any device has
 * one it is 100 pixels right of the visible centre. The view and the zoom map the aim from pixels
 * of the visible area to pixels of the simulation box, so in a wide view it may lie far outside
 * the box: the rules do not limit it.
 */
export class DeviceCombiner {
  private aim: Vec | null = null;
  private active: InputDevice | null = null;
  /** The device whose aim is in force: it may not be the one in control. */
  private aimedBy: InputDevice | null = null;
  constructor(private devices: readonly InputDevice[]) {}
  /** Whether the latest frame is a stick player's, aiming where a stick aimed: see aim assist. */
  stickAiming() {
    return !!(this.active?.stickAim && this.aimedBy?.stickAim);
  }
  /** Whether a device may stop the fire: it is in control, or no device is yet. */
  mayStopFire(device: InputDevice) {
    return this.active === null || this.active === device;
  }
  /** Whether the device is the one in control: the most recently used one. */
  inControl(device: InputDevice) {
    return this.active === device;
  }
  /** `view` is the window's view on the game paths; the default is the 550x450 of fixtures and tests. */
  frame(s: Settings, view: ViewGeometry = viewGeometry()): InputFrame {
    const polled = this.devices.map((device) => ({ device, input: device.poll(s, view) }));
    const used = polled.filter(({ input }) => input.used);
    if (used.length === 1 || (used.length && !this.active)) this.active = used[0].device;
    const input = polled.find(({ device }) => device === this.active)?.input ?? IDLE;
    if (input.aim) {
      this.aim = input.aim;
      this.aimedBy = this.active;
    }
    const aim = this.aim ?? { x: view.visible.cx + 100, y: view.visible.cy };
    return {
      move: { ...input.move },
      held: { ...input.held },
      fire: input.fire,
      secondary: input.secondary,
      aim: visibleToBox(view, aim),
      // Never held, unlike the aim: it is there only while the device gives one.
      ...(input.teleport && { teleport: visibleToBox(view, input.teleport) }),
    };
  }
  watch(pause?: Settings, keep?: boolean) {
    for (const device of this.devices) device.watch?.(pause, keep);
  }
  release(stopFire?: boolean, hold?: Settings) {
    for (const device of this.devices) device.release(stopFire, hold);
  }
  dispose() {
    for (const device of this.devices) device.dispose();
  }
}
