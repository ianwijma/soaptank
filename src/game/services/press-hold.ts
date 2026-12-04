import { PressHold, type HoldHint } from '../core/press-hold';

/**
 * The browser side of press and hold (`core/press-hold.ts`). A control registers its hint with
 * `holdHint`, used as its React `ref`; one set of document listeners serves them all, so a control
 * that is rendered again in the middle of a press keeps it. Browser only.
 *
 * After a press whose hint was shown, the events a browser still sends for it (`mousedown`,
 * `mouseup`, `click`) are stopped before any handler of the page, so the control does not act and
 * does not take focus. The long-press menu is stopped too, and `.hold-target` (globals.css) keeps
 * a long press from selecting text.
 */
const hints = new WeakMap<Element, HoldHint>();
/** How long after the finger lifts the browser may still send the press's own events. */
const AFTER_PRESS_MS = 600;
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  const hold = new PressHold<Element>((run, ms) => {
    const timer = window.setTimeout(run, ms);
    return () => window.clearTimeout(timer);
  });
  let release = () => {};
  const swallowAfter = (control: Element) => {
    const swallow = (event: Event) => {
      if (!control.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    // `contextmenu` too: some systems send the long press's menu only after the finger lifts.
    const types = ['mousedown', 'mouseup', 'click', 'contextmenu'] as const;
    for (const type of types) document.addEventListener(type, swallow, true);
    const timer = window.setTimeout(() => release(), AFTER_PRESS_MS);
    release = () => {
      release = () => {};
      window.clearTimeout(timer);
      for (const type of types) document.removeEventListener(type, swallow, true);
    };
  };
  document.addEventListener(
    'pointerdown',
    (event) => {
      // The next press is its own: nothing of the last one is waited for any more.
      release();
      for (let node = event.target as Element | null; node; node = node.parentElement) {
        const hint = hints.get(node);
        if (!hint) continue;
        hold.down(event, node, hint);
        return;
      }
    },
    true,
  );
  document.addEventListener('pointermove', (event) => hold.move(event), true);
  const end = (event: PointerEvent) => {
    const control = hold.up(event);
    if (control) swallowAfter(control);
  };
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
  document.addEventListener(
    'contextmenu',
    (event) => {
      // Only while a finger rests there: a mouse's menu on the same control is left alone.
      if (hold.pressed?.contains(event.target as Node)) event.preventDefault();
    },
    true,
  );
}

/** A `ref` for a control whose hover text a finger shows by press and hold. */
export const holdHint =
  (show: () => void, hide: () => void) =>
  (control: Element | null): (() => void) | undefined => {
    if (!control) return;
    listen();
    hints.set(control, { show, hide });
    control.classList.add('hold-target');
    return () => {
      // Only this render's entry: the next render's `ref` has set its own by now.
      if (hints.get(control)?.show === show) hints.delete(control);
    };
  };
