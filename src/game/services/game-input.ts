import type { InputFrame, Settings } from '../core/types';
import { viewGeometry, type ViewGeometry } from '../core/view-geometry';
import { DeviceCombiner, type DeviceAction } from './input-device';
import { KeyboardMouseDevice } from './keyboard-mouse-device';

/** What the game tells the input about the picture it aims in. */
export interface InputView {
  /** The view of the window now. Left out, it is the 550x450 view of fixtures and tests. */
  view?: () => ViewGeometry;
  /** The element that shows the visible area, for the pointer's screen rectangle. Left out, the host. */
  area?: () => HTMLElement;
}

/** Combines the input devices into the one input record a World step takes. */
export class GameInput {
  private devices: DeviceCombiner;
  private view: () => ViewGeometry;
  constructor(
    host: HTMLElement,
    private settings: () => Settings,
    onPause: () => void,
    private onLock: () => void,
    private onStopFire: () => void = () => {},
    { view = () => viewGeometry(), area }: InputView = {},
  ) {
    this.view = view;
    const emit = (action: DeviceAction) => {
      if (action === 'pause') onPause();
      else if (action === 'lock') this.onLock();
      else this.onStopFire();
    };
    this.devices = new DeviceCombiner([new KeyboardMouseDevice(host, settings, emit, area)]);
  }
  frame(): InputFrame {
    return this.devices.frame(this.settings(), this.view());
  }
  clear(stopFire = true) {
    this.devices.release(stopFire);
  }
  dispose() {
    this.devices.dispose();
  }
}
