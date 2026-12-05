import { VISIBLE_AREA } from '../core/constants';
import { DRAW_SIZE_DESKTOP } from '../core/draw-size';
import { stageScale, viewAtScale, type WindowView } from '../core/view-geometry';

type Listener = (view: WindowView) => void;

/** Which scale rule the stage follows (see `stageScale`): the game, or a 550x450 layout. */
export type StageMode = 'game' | 'fixed';

/**
 * Owns the view of the window: what part of the field the player sees and where the simulation box
 * sits in it. It is the one place that turns the window's CSS size, the draw size and the screen
 * into a `WindowView`; the game shell hands that to everything that draws or aims.
 *
 * It watches the shell element (`.site-shell`, which covers the window exactly), the scale probe
 * and the window for resizes and orientation changes, and answers `setMode` at once, so a change of
 * screen is already in the view when the next frame is drawn. The draw size is read from the
 * stylesheet's `--draw-size` (the device default is its media query; the settings will set it
 * there). Browser only.
 *
 * The stylesheet lays the stage out with the same two rules, in CSS only, for the first paint:
 * `--stage-fit` is `--draw-size` while `data-stage-scale="draw"` and `min(--draw-size, fit)`
 * otherwise, and `--view-width`, `--view-height`, `--view-left` and `--view-top` follow from it.
 * `e2e/wide-view.spec.ts` keeps the two equal.
 */
export class WindowViewSource {
  private shell: HTMLElement | null = null;
  /** The stage box's element (`.stage-space`), whose laid-out place is where the box is. */
  private space: HTMLElement | null = null;
  private listeners = new Set<Listener>();
  private observer: ResizeObserver | null = null;
  private mode: StageMode = 'fixed';
  private view: WindowView = viewAtScale({
    width: VISIBLE_AREA.width,
    height: VISIBLE_AREA.height,
    scale: 1,
  });
  private readonly onResize = () => this.refresh();

  /** The view of the window now. The same object until something changes. */
  get current(): WindowView {
    return this.view;
  }

  /**
   * Starts watching `shell` and the window. `probe` is the invisible element whose width follows
   * `--stage-fit`: it resizes whenever the scale changes (the draw size, the phone media query,
   * the screen), which the shell's own size does not tell.
   */
  attach(shell: HTMLElement, probe?: HTMLElement, space?: HTMLElement) {
    this.detach();
    this.shell = shell;
    this.space = space ?? null;
    shell.dataset.stageScale = this.mode === 'game' ? 'draw' : 'fit';
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    this.observer = new ResizeObserver(this.onResize);
    this.observer.observe(shell);
    if (probe) this.observer.observe(probe);
    this.refresh();
  }

  /** The screen changed: the game is laid out at the draw size, the other screens at min(draw size, fit). */
  setMode(mode: StageMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    if (this.shell) this.shell.dataset.stageScale = mode === 'game' ? 'draw' : 'fit';
    this.refresh();
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Reads the window and the draw size again and publishes a changed view. */
  refresh() {
    const shell = this.shell;
    if (!shell) return;
    const frame = shell.getBoundingClientRect(),
      { width, height } = frame,
      // Read back from the stylesheet, so a draw size set there counts as one set here.
      style = getComputedStyle(shell),
      declared = Number.parseFloat(style.getPropertyValue('--draw-size')),
      drawSize = declared > 0 ? declared : DRAW_SIZE_DESKTOP,
      inset = (side: string) => Number.parseFloat(style.getPropertyValue(`--safe-${side}`)) || 0,
      insets = {
        top: inset('top'),
        right: inset('right'),
        bottom: inset('bottom'),
        left: inset('left'),
      },
      scale = stageScale({ width, height, drawSize, game: this.mode === 'game', insets }),
      // Where the stylesheet put the box: measured, not worked out again, so the renderer agrees
      // with whichever rule the browser applied (whole pixels with `round()`, centred without).
      placed = this.space?.getBoundingClientRect(),
      next = viewAtScale({
        width,
        height,
        scale,
        origin: placed ? { x: placed.left - frame.left, y: placed.top - frame.top } : undefined,
      }),
      now = this.view;
    if (
      next.visible.width === now.visible.width &&
      next.visible.height === now.visible.height &&
      next.drawSize === now.drawSize &&
      next.origin?.x === now.origin?.x &&
      next.origin?.y === now.origin?.y
    )
      return;
    this.view = next;
    for (const listener of [...this.listeners]) listener(next);
  }

  private detach() {
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    this.observer?.disconnect();
    this.observer = null;
  }

  dispose() {
    this.detach();
    this.shell = null;
  }
}
