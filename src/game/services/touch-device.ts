import {
  secondaryButtonAt,
  stickPush,
  TOUCH_AIM_DISTANCE,
  TOUCH_BUTTON_RADIUS,
  type StickTouch,
} from '../core/touch-stick';
import type { Settings, Vec } from '../core/types';
import {
  boxToVisible,
  teleportPoint,
  viewGeometry,
  type ViewGeometry,
} from '../core/view-geometry';
import type { DeviceAction, DeviceInput, InputDevice } from './input-device';

/**
 * What is under the player's thumbs, in client pixels: the two sticks, each null while it is not
 * held, and the secondary-fire button, which is there while the aim stick is.
 */
export interface TouchSticks {
  move: StickTouch | null;
  aim: StickTouch | null;
  button: { at: Vec; pressed: boolean } | null;
}
type Side = 'move' | 'aim';
const SIDES: readonly Side[] = ['move', 'aim'];
type Held = StickTouch & { id: number };

/**
 * Floating twin sticks (docs/v2-plan.md, section 6, workstream B, "Touch"). A stick appears where a
 * thumb lands: in the left half of the screen it moves, in the right half it aims, or the other way
 * round with the sticks swapped. The primary weapons fire while the aim stick is held, and a button
 * beside it fires the secondary. A teleport goes as far as the aim stick is pushed. A thumb keeps
 * its stick wherever it goes.
 *
 * Only touches on the game canvas count: the HUD buttons and the DOM panels lie over it and take
 * their own taps. What is drawn on the canvas, as the bars and the weapon panel are, blocks no
 * stick. The keyboard and mouse device ignores touch pointers.
 */
export class TouchDevice implements InputDevice {
  private held: Record<Side, Held | null> = { move: null, aim: null };
  /** Where the button stands; set when the aim stick lands and counting only while it is held. */
  private button: Vec = { x: 0, y: 0 };
  /** The pointer holding the button down. */
  private pressing: number | null = null;
  /** A new touch or a thumb that moved, which no poll has reported yet. */
  private used = false;
  private abort = new AbortController();
  /** `host` takes the events; `area` is the element that shows the visible area. */
  constructor(
    host: HTMLElement,
    private emit: (action: DeviceAction) => void,
    area: () => HTMLElement = () => host,
    swapped: () => boolean = () => false,
  ) {
    const signal = this.abort.signal;
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType !== 'touch') return;
        if ((e.target as HTMLElement).closest('button,input,select,textarea,[role="dialog"]'))
          return;
        const at = { x: e.clientX, y: e.clientY };
        // The button comes first: a touch on it is never a stick.
        if (this.onButton(at)) {
          if (this.pressing === null) {
            this.pressing = e.pointerId;
            this.used = true;
          }
          return;
        }
        const rect = area().getBoundingClientRect();
        const left = at.x < rect.left + rect.width / 2;
        const side: Side = left !== swapped() ? 'move' : 'aim';
        // A second thumb for a stick that is held is ignored.
        if (this.held[side]) return;
        this.held[side] = { id: e.pointerId, origin: at, at };
        if (side === 'aim') this.button = secondaryButtonAt(at, rect);
        this.used = true;
      },
      { signal },
    );
    host.addEventListener(
      'pointermove',
      (e) => {
        const side = this.sideOf(e);
        if (!side) return;
        const stick = this.held[side]!;
        if (stick.at.x === e.clientX && stick.at.y === e.clientY) return;
        stick.at = { x: e.clientX, y: e.clientY };
        this.used = true;
      },
      { signal },
    );
    host.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerType !== 'touch') return;
        if (e.pointerId === this.pressing) this.pressing = null;
        const side = this.sideOf(e);
        if (!side) return;
        this.held[side] = null;
        if (side !== 'aim') return;
        // The button goes with its stick, even with a finger still on it.
        this.pressing = null;
        emit('release-fire');
      },
      { signal },
    );
    host.addEventListener(
      'pointercancel',
      (e) => {
        if (e.pointerType === 'touch') this.release();
      },
      { signal },
    );
    // A long press must not open the browser's menu over a stick.
    host.addEventListener(
      'contextmenu',
      (e) => {
        if (SIDES.some((side) => this.held[side])) e.preventDefault();
      },
      { signal },
    );
    window.addEventListener('blur', () => this.release(), { signal });
    // A rotation or resize moves the picture under the thumbs: a stick's origin would be stale.
    window.addEventListener('resize', () => this.release(), { signal });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.release();
      },
      { signal },
    );
  }
  private onButton({ x, y }: Vec) {
    const dx = x - this.button.x,
      dy = y - this.button.y;
    return !!this.held.aim && dx * dx + dy * dy <= TOUCH_BUTTON_RADIUS * TOUCH_BUTTON_RADIUS;
  }
  private sideOf(e: PointerEvent) {
    if (e.pointerType !== 'touch') return undefined;
    return SIDES.find((side) => this.held[side]?.id === e.pointerId);
  }
  /** What to draw. A stick is replaced, never changed, so a caller may keep what it was given. */
  sticks(): TouchSticks {
    const copy = (stick: Held | null) => stick && { origin: stick.origin, at: stick.at };
    return {
      move: copy(this.held.move),
      aim: copy(this.held.aim),
      button: this.held.aim ? { at: this.button, pressed: this.pressing !== null } : null,
    };
  }
  poll(_: Settings, view: ViewGeometry = viewGeometry()): DeviceInput {
    const used = this.used;
    this.used = false;
    const { move, aim } = this.held;
    const input: DeviceInput = {
      move: move ? stickPush(move) : { x: 0, y: 0 },
      held: { x: false, y: false },
      fire: !!aim,
      secondary: this.pressing !== null,
      aim: null,
      used,
    };
    const push = aim && stickPush(aim);
    // With no push there is no aim and no teleport point: a teleport goes to the aim point.
    if (push && (push.x || push.y)) {
      input.aim = aimPoint(view, push);
      input.teleport = teleportPoint(view, push);
    }
    return input;
  }
  release(stopFire = true) {
    const firing = !!this.held.aim;
    this.held = { move: null, aim: null };
    this.pressing = null;
    this.used = false;
    if (stopFire && firing) this.emit('release-fire');
  }
  dispose() {
    this.release();
    this.abort.abort();
  }
}

/** A point at the aim distance from the tank, which is at the box's centre. */
function aimPoint(view: ViewGeometry, push: Vec): Vec {
  const length = Math.sqrt(push.x * push.x + push.y * push.y);
  return boxToVisible(view, {
    x: view.box.cx + (push.x / length) * TOUCH_AIM_DISTANCE,
    y: view.box.cy + (push.y / length) * TOUCH_AIM_DISTANCE,
  });
}
