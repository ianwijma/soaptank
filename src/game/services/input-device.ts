import type { InputFrame, Movement, Settings, Vec } from '../core/types';
import { viewGeometry, visibleToBox, type ViewGeometry } from '../core/view-geometry';

/** Something a device asks for outside the per-step record. */
export type DeviceAction = 'pause' | 'lock' | 'release-fire';

/**
 * What one device contributes to one step. `aim` is in pixels of the visible area of the view the
 * device was polled with, before zoom; null means the device has no opinion.
 */
export interface DeviceInput extends Movement {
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

const IDLE: DeviceInput = {
  move: { x: 0, y: 0 },
  held: { x: false, y: false },
  fire: false,
  secondary: false,
  aim: null,
};

const sameInput = (a: DeviceInput, b: DeviceInput) =>
  a.move.x === b.move.x &&
  a.move.y === b.move.y &&
  a.held.x === b.held.x &&
  a.held.y === b.held.y &&
  a.fire === b.fire &&
  a.secondary === b.secondary &&
  a.aim?.x === b.aim?.x &&
  a.aim?.y === b.aim?.y;

/**
 * Turns the devices' contributions into the per-step input record. The most recently used device
 * takes over everything: movement, aim and fire (decided by the maintainer on 2026-12-04). A
 * device is used in a step when what it gives differs from what it gave in the step before; of two
 * used in the same step, the later one in the list counts. While the device that counts has no aim,
 * the aim stays as it was. Before any device has one it is 100 pixels right of the visible centre.
 * The view and the zoom map the aim from pixels of the visible area to pixels of the simulation
 * box, so in a wide view it may lie far outside the box: the rules do not limit it.
 */
export class DeviceCombiner {
  private aim: Vec | null = null;
  private active: InputDevice | null = null;
  private last = new Map<InputDevice, DeviceInput>();
  constructor(private devices: readonly InputDevice[]) {}
  /** `view` is the window's view on the game paths; the default is the 550x450 of fixtures and tests. */
  frame(s: Settings, view: ViewGeometry = viewGeometry()): InputFrame {
    for (const device of this.devices) {
      const input = device.poll(s, view);
      if (!sameInput(input, this.last.get(device) ?? IDLE)) this.active = device;
      this.last.set(device, input);
    }
    const input = (this.active && this.last.get(this.active)) || IDLE;
    if (input.aim) this.aim = input.aim;
    const aim = this.aim ?? { x: view.visible.cx + 100, y: view.visible.cy };
    return {
      move: { ...input.move },
      held: { ...input.held },
      fire: input.fire,
      secondary: input.secondary,
      aim: visibleToBox(view, aim),
    };
  }
  release(stopFire?: boolean) {
    // Letting go through a release is not a use. A device keeps its aim over it.
    for (const [device, input] of this.last) this.last.set(device, { ...IDLE, aim: input.aim });
    for (const device of this.devices) device.release(stopFire);
  }
  dispose() {
    for (const device of this.devices) device.dispose();
  }
}
