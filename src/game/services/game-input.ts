import type { InputFrame, Settings } from '../core/types';
import { DeviceCombiner, type DeviceAction } from './input-device';
import { KeyboardMouseDevice } from './keyboard-mouse-device';

/** Combines the input devices into the one input record a World step takes. */
export class GameInput {
  private devices: DeviceCombiner;
  constructor(
    host: HTMLElement,
    private settings: () => Settings,
    onPause: () => void,
    private onLock: () => void,
    private onStopFire: () => void = () => {},
  ) {
    const emit = (action: DeviceAction) => {
      if (action === 'pause') onPause();
      else if (action === 'lock') this.onLock();
      else this.onStopFire();
    };
    this.devices = new DeviceCombiner([new KeyboardMouseDevice(host, settings, emit)]);
  }
  frame(): InputFrame {
    return this.devices.frame(this.settings());
  }
  clear(stopFire = true) {
    this.devices.release(stopFire);
  }
  dispose() {
    this.devices.dispose();
  }
}
