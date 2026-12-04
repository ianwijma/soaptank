import { stickPush, TOUCH_AIM_DISTANCE, type StickTouch } from '../core/touch-stick';
import type { Settings, Vec } from '../core/types';
import { boxToVisible, viewGeometry, type ViewGeometry } from '../core/view-geometry';
import type { DeviceAction, DeviceInput, InputDevice } from './input-device';

/** The two sticks under the player's thumbs, in client pixels; null while a stick is not held. */
export interface TouchSticks {
  move: StickTouch | null;
  aim: StickTouch | null;
}
type Side = keyof TouchSticks;
const SIDES: readonly Side[] = ['move', 'aim'];
type Held = StickTouch & { id: number };

/**
 * Floating twin sticks (docs/v2-plan.md, section 6, workstream B, "Touch"). A stick appears where a
 * thumb lands: in the left half of the screen it moves, in the right half it aims, and the primary
 * weapons fire while the aim stick is held. A thumb keeps its stick wherever it goes.
 *
 * Only touches on the game canvas count: the HUD buttons and the DOM panels lie over it and take
 * their own taps. What is drawn on the canvas, as the bars and the weapon panel are, blocks no
 * stick. The keyboard and mouse device ignores touch pointers.
 */
export class TouchDevice implements InputDevice {
  readonly stickAim = true;
  private held: Record<Side, Held | null> = { move: null, aim: null };
  /** A new thumb or a thumb that moved, which no poll has reported yet. */
  private used = false;
  private abort = new AbortController();
  /** `host` takes the events; `area` is the element that shows the visible area. */
  constructor(
    host: HTMLElement,
    private emit: (action: DeviceAction) => void,
    area: () => HTMLElement = () => host,
  ) {
    const signal = this.abort.signal;
    host.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType !== 'touch') return;
        if ((e.target as HTMLElement).closest('button,input,select,textarea,[role="dialog"]'))
          return;
        const rect = area().getBoundingClientRect();
        const side: Side = e.clientX < rect.left + rect.width / 2 ? 'move' : 'aim';
        // A second thumb in the same half is ignored.
        if (this.held[side]) return;
        const at = { x: e.clientX, y: e.clientY };
        this.held[side] = { id: e.pointerId, origin: at, at };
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
        const side = this.sideOf(e);
        if (!side) return;
        this.held[side] = null;
        if (side === 'aim') emit('release-fire');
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
  private sideOf(e: PointerEvent) {
    if (e.pointerType !== 'touch') return undefined;
    return SIDES.find((side) => this.held[side]?.id === e.pointerId);
  }
  /** What to draw. A stick is replaced, never changed, so a caller may keep what it was given. */
  sticks(): TouchSticks {
    const copy = (stick: Held | null) => stick && { origin: stick.origin, at: stick.at };
    return { move: copy(this.held.move), aim: copy(this.held.aim) };
  }
  poll(_: Settings, view: ViewGeometry = viewGeometry()): DeviceInput {
    const used = this.used;
    this.used = false;
    const { move, aim } = this.held;
    return {
      move: move ? stickPush(move) : { x: 0, y: 0 },
      held: { x: false, y: false },
      fire: !!aim,
      secondary: false,
      aim: aim ? aimPoint(view, stickPush(aim)) : null,
      used,
    };
  }
  release(stopFire = true) {
    const firing = !!this.held.aim;
    this.held = { move: null, aim: null };
    this.used = false;
    if (stopFire && firing) this.emit('release-fire');
  }
  dispose() {
    this.release();
    this.abort.abort();
  }
}

/** A point at the aim distance from the tank, which is at the box's centre; null for no push. */
function aimPoint(view: ViewGeometry, push: Vec): Vec | null {
  const length = Math.sqrt(push.x * push.x + push.y * push.y);
  if (!length) return null;
  return boxToVisible(view, {
    x: view.box.cx + (push.x / length) * TOUCH_AIM_DISTANCE,
    y: view.box.cy + (push.y / length) * TOUCH_AIM_DISTANCE,
  });
}
