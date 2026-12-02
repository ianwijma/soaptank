import { SIMULATION_BOX, VISIBLE_AREA } from '../core/constants';
import type { InputFrame, Settings, Vec } from '../core/types';

/** Something a device asks for outside the per-step record. */
export type DeviceAction = 'pause' | 'lock' | 'release-fire';

/**
 * What one device contributes to one step. `aim` is in pixels of the visible area, before zoom;
 * null means the device has no opinion.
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
  /** Called once per World.step, never on artwork-only frames. */
  poll(settings: Settings): DeviceInput;
  /** Focus loss, pause, or GameInput.clear. With `stopFire` false the device sends no release-fire action. */
  release(stopFire?: boolean): void;
  dispose(): void;
}

/** The aim of a record before any device has one: 100 pixels right of the visible center. */
const DEFAULT_AIM: Vec = { x: VISIBLE_AREA.cx + 100, y: VISIBLE_AREA.cy };

/**
 * Turns the devices' contributions into the per-step input record: each button is on when any
 * device holds it, the aim is the last one a device gave (zoom then maps it from pixels of the
 * visible area to pixels of the simulation box), and a device with no aim leaves it as it was.
 *
 * There is one device today. Which aim counts when two devices give one in the same step is not
 * decided; that belongs to the controls work (plan, workstream B), and nothing may rely on it.
 */
export class DeviceCombiner {
  private aim: Vec = { ...DEFAULT_AIM };
  constructor(private devices: readonly InputDevice[]) {}
  frame(s: Settings): InputFrame {
    const input = {
      up: false,
      down: false,
      left: false,
      right: false,
      fire: false,
      secondary: false,
    };
    for (const device of this.devices) {
      const d = device.poll(s);
      input.up ||= d.up;
      input.down ||= d.down;
      input.left ||= d.left;
      input.right ||= d.right;
      input.fire ||= d.fire;
      input.secondary ||= d.secondary;
      if (d.aim) this.aim = d.aim;
    }
    return {
      ...input,
      aim: {
        x: SIMULATION_BOX.cx + (this.aim.x - VISIBLE_AREA.cx) / s.zoom,
        y: SIMULATION_BOX.cy + (this.aim.y - VISIBLE_AREA.cy) / s.zoom,
      },
    };
  }
  release(stopFire?: boolean) {
    for (const device of this.devices) device.release(stopFire);
  }
  dispose() {
    for (const device of this.devices) device.dispose();
  }
}
