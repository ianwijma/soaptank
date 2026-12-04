import type { InputFrame, Settings } from '../core/types';
import { viewGeometry, type ViewGeometry } from '../core/view-geometry';
import { DeviceCombiner, type DeviceFactory, type InputDevice } from './input-device';
import { KeyboardMouseDevice } from './keyboard-mouse-device';
import { TouchDevice, type TouchOptions, type TouchSticks } from './touch-device';

/** What the game tells the input about the picture it aims in. */
export interface InputView {
  /** The view of the window now. Left out, it is the 550x450 view of fixtures and tests. */
  view?: () => ViewGeometry;
  /** The element that shows the visible area, for the pointer's screen rectangle. Left out, the host. */
  area?: () => HTMLElement;
  /**
   * Devices beside the keyboard and mouse and touch, in the order of the combiner, which has them
   * between those two. The game has a gamepad.
   */
  devices?: readonly DeviceFactory[];
  /** The map action, which is about the picture: it changes how the minimap is shown. */
  onMap?: () => void;
  /** The safe-area insets in CSS pixels, which touch controls keep inside. Left out, none. */
  insets?: TouchOptions['insets'];
}

/** Combines the input devices into the one input record a World step takes. */
export class GameInput {
  private devices: DeviceCombiner;
  private view: () => ViewGeometry;
  private touch: TouchDevice;
  constructor(
    host: HTMLElement,
    private settings: () => Settings,
    onPause: () => void,
    private onLock: () => void,
    private onStopFire: () => void = () => {},
    { view = () => viewGeometry(), area, devices = [], onMap = () => {}, insets }: InputView = {},
  ) {
    this.view = view;
    const keyboardMouse: DeviceFactory = (emit) =>
      new KeyboardMouseDevice(host, settings, emit, area);
    const create = <D extends InputDevice>(factory: (...a: Parameters<DeviceFactory>) => D) => {
      const device: D = factory((action) => {
        if (action === 'pause') onPause();
        else if (action === 'lock') this.onLock();
        else if (action === 'map') onMap();
        // A fire button let go on a device that is not in control leaves the fire alone.
        else if (this.devices.mayStopFire(device)) this.onStopFire();
      });
      return device;
    };
    // Made first, so that on blur it stops its own fire before the keyboard and mouse device
    // pauses the game; in the combiner's order it is last.
    this.touch = create(
      (emit) =>
        new TouchDevice(host, emit, {
          area,
          insets,
          swapped: () => settings().swapSticks,
          shown: () => this.devices.inControl(this.touch),
        }),
    );
    this.devices = new DeviceCombiner([...[keyboardMouse, ...devices].map(create), this.touch]);
  }
  /** The touch sticks to draw; null while another device is in control, or none is. */
  sticks(): TouchSticks | null {
    return this.devices.inControl(this.touch) ? this.touch.sticks() : null;
  }
  frame(): InputFrame {
    return this.devices.frame(this.settings(), this.view());
  }
  /** A frame without a step: see `InputDevice.watch`. */
  watch() {
    this.devices.watch();
  }
  clear(stopFire = true) {
    this.devices.release(stopFire);
  }
  dispose() {
    this.devices.dispose();
  }
}
