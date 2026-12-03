import type { InputFrame, Settings, Vec } from '../core/types';
import { viewGeometry, visibleToBox, type ViewGeometry } from '../core/view-geometry';

/** Something a device asks for outside the per-step record. */
export type DeviceAction = 'pause' | 'lock' | 'release-fire';

/**
 * What one device contributes to one step. `aim` is in pixels of the visible area of the view the
 * device was polled with, before zoom; null means the device has no opinion.
 */
export interface DeviceInput {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  fire: boolean;
  secondary: boolean;
  aim: Vec | null;
}

export interface InputDevice {
  /**
   * Called once per World.step, never on artwork-only frames. `view` is the view the aim is
   * measured in (the game passes the window's; the default is the 550x450 of fixtures and tests).
   */
  poll(settings: Settings, view?: ViewGeometry): DeviceInput;
  /** Focus loss, pause, or GameInput.clear. With `stopFire` false the device sends no release-fire action. */
  release(stopFire?: boolean): void;
  dispose(): void;
}

/**
 * Turns the devices' contributions into the per-step input record: each button is on when any
 * device holds it, the aim is the last one a device gave (the view and the zoom then map it from
 * pixels of the visible area to pixels of the simulation box, so in a wide view the aim may lie far
 * outside the box: the rules do not limit it), and a device with no aim leaves it as it was. Before
 * any device has one the aim is 100 pixels right of the visible centre.
 *
 * There is one device today. Which aim counts when two devices give one in the same step is not
 * decided; that belongs to the controls work (plan, workstream B), and nothing may rely on it.
 */
export class DeviceCombiner {
  private aim: Vec | null = null;
  constructor(private devices: readonly InputDevice[]) {}
  /** `view` is the window's view on the game paths; the default is the 550x450 of fixtures and tests. */
  frame(s: Settings, view: ViewGeometry = viewGeometry()): InputFrame {
    const input = {
      up: false,
      down: false,
      left: false,
      right: false,
      fire: false,
      secondary: false,
    };
    for (const device of this.devices) {
      const d = device.poll(s, view);
      input.up ||= d.up;
      input.down ||= d.down;
      input.left ||= d.left;
      input.right ||= d.right;
      input.fire ||= d.fire;
      input.secondary ||= d.secondary;
      if (d.aim) this.aim = d.aim;
    }
    const aim = this.aim ?? { x: view.visible.cx + 100, y: view.visible.cy };
    return {
      ...input,
      aim: visibleToBox({ ...view, zoom: s.zoom }, aim),
    };
  }
  release(stopFire?: boolean) {
    for (const device of this.devices) device.release(stopFire);
  }
  dispose() {
    for (const device of this.devices) device.dispose();
  }
}
