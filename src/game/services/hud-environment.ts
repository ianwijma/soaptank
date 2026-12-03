import { isPhone } from '../core/draw-size';
import type { HudLayoutKind, Insets } from '../core/hud-layout';

/** What the HUD layout needs of the device besides the view: its kind and the safe-area insets. */
export interface HudEnvironment {
  readonly kind: HudLayoutKind;
  /** CSS pixels, as `env(safe-area-inset-*)` gives them. */
  readonly insets: Insets;
}

type Listener = (environment: HudEnvironment) => void;

const NONE: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const DESKTOP: HudEnvironment = { kind: 'desktop', insets: NONE };

/**
 * Reads the device kind and the safe-area insets for the HUD layout, and tells of a change. The
 * kind is `isPhone` with the same inputs the stylesheet's `--draw-size` media query uses: a coarse
 * primary pointer and a shorter SCREEN side (not window side) under 600 CSS pixels. The insets come
 * from an invisible element whose padding is the four `env(safe-area-inset-*)` values. Browser only.
 */
export class HudEnvironmentSource {
  private listeners = new Set<Listener>();
  private value: HudEnvironment = DESKTOP;
  private probe: HTMLElement | null = null;
  private coarse: MediaQueryList | null = null;
  private readonly onChange = () => this.refresh();

  /** The environment now. The same object until something changes. */
  get current(): HudEnvironment {
    return this.value;
  }

  /** Starts watching; `parent` holds the invisible inset probe. */
  attach(parent: HTMLElement) {
    this.detach();
    const probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:absolute;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    parent.appendChild(probe);
    this.probe = probe;
    this.coarse = window.matchMedia('(pointer: coarse)');
    this.coarse.addEventListener('change', this.onChange);
    window.addEventListener('resize', this.onChange);
    window.addEventListener('orientationchange', this.onChange);
    this.refresh();
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  refresh() {
    const probe = this.probe;
    if (!probe) return;
    const style = getComputedStyle(probe),
      px = (value: string) => {
        const n = Number.parseFloat(value);
        return Number.isFinite(n) && n > 0 ? n : 0;
      },
      insets = {
        top: px(style.paddingTop),
        right: px(style.paddingRight),
        bottom: px(style.paddingBottom),
        left: px(style.paddingLeft),
      },
      kind: HudLayoutKind = isPhone({
        coarsePointer: this.coarse?.matches ?? false,
        shortSide: Math.min(window.screen.width, window.screen.height),
      })
        ? 'phone'
        : 'desktop',
      now = this.value;
    if (
      kind === now.kind &&
      insets.top === now.insets.top &&
      insets.right === now.insets.right &&
      insets.bottom === now.insets.bottom &&
      insets.left === now.insets.left
    )
      return;
    this.value = { kind, insets };
    for (const listener of [...this.listeners]) listener(this.value);
  }

  private detach() {
    this.coarse?.removeEventListener('change', this.onChange);
    window.removeEventListener('resize', this.onChange);
    window.removeEventListener('orientationchange', this.onChange);
    this.probe?.remove();
    this.probe = null;
    this.coarse = null;
  }

  dispose() {
    this.detach();
  }
}
