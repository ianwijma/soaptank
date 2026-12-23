/**
 * The one owner of the game's picture: the current renderer, its silent repair (decision 281,
 * docs/photoreal-only-spec.md section 4) and the frozen copy shown meanwhile. `render/repair` says
 * what to do, this does it. The viewport talks only to this, so that nothing of it holds on to a
 * renderer that step B has replaced. The World is never touched: it is only drawn, or not stepped.
 */
import type { HudLayout } from '../core/hud-layout';
import type { Settings, Vec } from '../core/types';
import type { ViewGeometry } from '../core/view-geometry';
import { NO_SHAKE } from '../render/drawn-shake';
import { logLine } from './game-log';
import type { DrawOutcome, GameRenderer } from '../render/pixi-renderer';
import { Repair, type RepairCommand, type RepairEvent, type RepairLog } from '../render/repair';
import type { RenderScale } from '../render/sharpness';
import type { World } from '../simulation/world';

/** What is asked of a renderer; `GameRenderer`, or a test's stand-in. */
export type PictureRenderer = Pick<
  GameRenderer,
  | 'init'
  | 'destroy'
  | 'draw'
  | 'frame'
  | 'present'
  | 'cameraLag'
  | 'setView'
  | 'setRenderScale'
  | 'setHudLayout'
  | 'loadProgress'
  | 'failure'
  | 'showPhotoreal'
  | 'unsee'
  | 'reattach'
  | 'pictureLost'
  | 'contextLost'
  | 'captionsShown'
  | 'avatarShown'
  | 'captionsHidden'
  | 'avatarHidden'
  | 'holdBehindScreens'
  | 'menuOpen'
  | 'onContext'
  | 'rendered'
  | 'photoreal'
> & { app: { canvas: HTMLCanvasElement } };

/** The browser, as far as the picture needs it. */
export interface PictureHost {
  now(): number;
  /** Runs `run` once after `ms`; returns the function that takes it back. */
  later(run: () => void, ms: number): () => void;
  hidden(): boolean;
  /** Calls `listener` at each change of `hidden`. */
  onVisibility(listener: () => void): () => void;
  /** Calls `listener` when the player taps the game or presses a key. */
  onInput(game: HTMLElement, listener: () => void): () => void;
  createCanvas(): HTMLCanvasElement;
}

/** A key typed into one of these, over the frozen game, is not meant for the game. */
const TYPED_ELSEWHERE = 'dialog,[role="dialog"],input,textarea,select,[contenteditable]';
export const keyForGame = (target: EventTarget | null) =>
  !(target as Partial<Element> | null)?.closest?.(TYPED_ELSEWHERE);

const browser: PictureHost = {
  now: () => performance.now(),
  later: (run, ms) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
  hidden: () => document.visibilityState === 'hidden',
  onVisibility: (listener) => {
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
  onInput: (game, listener) => {
    const key = (event: KeyboardEvent) => {
      if (keyForGame(event.target)) listener();
    };
    game.addEventListener('pointerdown', listener);
    window.addEventListener('keydown', key);
    return () => {
      game.removeEventListener('pointerdown', listener);
      window.removeEventListener('keydown', key);
    };
  },
  createCanvas: () => document.createElement('canvas'),
};

/** The frozen copy is taken at most this often, and at least this often, while the game plays. */
export const COPY_PAUSE_MIN_MS = 1000;
export const COPY_PAUSE_MAX_MS = 10000;
/** The pause after a copy: this many times what it cost (1 ms of every second). */
export const COPY_COST_FACTOR = 1000;

export interface GamePictureOptions<R extends PictureRenderer> {
  /** A new renderer, not yet started. */
  create(): R;
  /** The element the canvases go into. */
  host: HTMLElement;
  world: World;
  settings(): Settings;
  /** Whether an upgrade or edit menu is up. */
  menuOpen(): boolean;
  /** A renderer's canvas is there, or is about to go. */
  attached?(renderer: R): void;
  detached?(renderer: R): void;
  /** Lets other graphics contexts go for step B; returns what lets them come back. */
  block?(): () => void;
  /** After `block`: a promise while one of those contexts may still be on its way. */
  settled?(): Promise<void> | null;
  /** The first picture is drawn (in this very task): the run can begin. */
  onStarted?(): void;
  /** No first picture came, also not from the quick tries. `start` tries anew. */
  onCannotStart?(failure: unknown): void;
  /** The run is held from now on: input goes and the run is saved. Not at the start. */
  onHold?(): void;
  /** The hold has lasted 10 s of visible time (once per hold). */
  onCrash?(): void;
  /** The picture is whole again. */
  onHealthy?(): void;
}

export class GamePicture<R extends PictureRenderer = PictureRenderer> {
  private current?: R;
  private building?: R;
  /** Counts the renderers dropped: a start that was given up finds it changed. */
  private dropped = 0;
  /** True from `start` on, until it gave up: a failure is repaired here. */
  private running = false;
  /** True until the first picture. */
  private starting = false;
  /** What the latest failed try threw, for the report. */
  private failure: unknown;
  private destroyed = false;
  private kept = 0;
  private repair: Repair;
  private hadLayer = false;
  private disarm?: () => void;
  private unlisten: (() => void)[] = [];
  private unblock?: () => void;
  private view?: ViewGeometry;
  private scale?: RenderScale;
  private layout?: HudLayout;
  private hideCaptions = false;
  private hideAvatar = false;
  private lag: Readonly<Vec> = NO_SHAKE;
  private still?: HTMLCanvasElement;
  /** The next copy is made here, so that one that fails leaves the last good one whole. */
  private spare?: HTMLCanvasElement;
  private copyFailed = false;
  private nextCopy = 0;

  constructor(
    private readonly options: GamePictureOptions<R>,
    private readonly env: PictureHost = browser,
  ) {
    this.repair = new Repair(() => this.current?.photoreal ?? this.hadLayer);
  }

  /** The renderer that draws now; none while a new one is being made. */
  get renderer() {
    return this.current;
  }

  /** True while the World must not be stepped. */
  get held() {
    return this.repair.holding || this.kept > 0 || !this.current || this.current.pictureLost;
  }

  /** Keeps the run held after the picture is whole again, until the returned call. */
  keepHold(): () => void {
    this.kept++;
    let released = false;
    return () => {
      if (!released) this.kept--;
      released = true;
    };
  }

  /** What the latest failed try or draw threw. */
  get lastFailure() {
    return this.failure;
  }

  get log(): RepairLog {
    return this.repair.log;
  }

  /** The last copy of the picture (half size), if one was taken. */
  get frozen() {
    return this.still ?? null;
  }

  /**
   * Puts the last picture over the game's canvas, for good: the loop has stopped, or the page is
   * going. A newer copy is taken when the picture can still be read; during a hold it is there.
   */
  freeze() {
    if (!this.repair.holding && this.present() && this.current) this.copy(this.current);
    if (this.still) this.options.host.appendChild(this.still);
  }

  /**
   * Makes the first renderer, or makes it again after `onCannotStart`. The run is held, unseen, until
   * `draw` has made a whole picture (`onStarted`), however long that takes; what fails on the way is
   * repaired as in a run.
   */
  start() {
    if (this.destroyed) return;
    this.running = this.starting = true;
    this.failure = undefined;
    if (!this.unlisten.length)
      this.unlisten.push(
        this.env.onVisibility(() => this.visibility()),
        this.env.onInput(this.options.host, () => {
          if (this.repair.holding) this.feed({ type: 'input' });
        }),
      );
    if (this.env.hidden()) this.feed({ type: 'hidden' });
    this.feed({ type: 'start' });
    void this.rebuild(false);
  }

  /** How far the start is: the share of the first field's guns that are up. */
  progress() {
    return this.current?.loadProgress(this.options.world) ?? 0;
  }

  /** Shows the canvas that `init` held. */
  show() {
    this.current?.showPhotoreal();
  }

  draw(alpha = 1) {
    const renderer = this.current;
    // Between two tries nothing is drawn.
    if (!renderer || (this.repair.holding && !this.repair.step)) return;
    const outcome = renderer.draw(this.options.world, this.options.settings(), alpha);
    this.drawn(renderer, outcome);
  }

  frame() {
    this.current?.frame(this.options.world);
  }

  /** False when the canvas holds no picture to read. */
  present() {
    if (!this.current || this.repair.holding) return false;
    try {
      return this.current.present();
    } catch (error) {
      console.warn('the picture could not be presented', error);
      return false;
    }
  }

  /** The background stands still with the picture. */
  cameraLag(alpha: number) {
    if (this.current && !this.repair.holding)
      this.lag = this.current.cameraLag(this.options.world, alpha);
    return this.lag;
  }

  setView(view: ViewGeometry) {
    this.view = view;
    this.current?.setView(view);
    this.building?.setView(view);
  }

  setRenderScale(scale: RenderScale) {
    this.scale = scale;
    this.current?.setRenderScale(scale);
    this.building?.setRenderScale(scale);
  }

  setHudLayout(layout: HudLayout) {
    this.layout = layout;
    this.current?.setHudLayout(layout);
    this.building?.setHudLayout(layout);
  }

  set captionsHidden(hidden: boolean) {
    this.hideCaptions = hidden;
    if (this.current) this.current.captionsHidden = hidden;
  }

  set avatarHidden(hidden: boolean) {
    this.hideAvatar = hidden;
    if (this.current) this.current.avatarHidden = hidden;
  }

  get captionsShown() {
    return this.current?.captionsShown ?? false;
  }

  get avatarShown() {
    return this.current?.avatarShown ?? false;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.running = false;
    this.disarm?.();
    for (const off of this.unlisten) off();
    this.drop();
    this.release();
    for (const canvas of [this.still, this.spare]) {
      if (!canvas) continue;
      canvas.remove();
      canvas.width = canvas.height = 0;
    }
  }

  private make() {
    const renderer = this.options.create();
    renderer.holdBehindScreens = true;
    renderer.menuOpen = this.options.menuOpen;
    renderer.captionsHidden = this.hideCaptions;
    renderer.avatarHidden = this.hideAvatar;
    if (this.view) renderer.setView(this.view);
    if (this.scale) renderer.setRenderScale(this.scale);
    if (this.layout) renderer.setHudLayout(this.layout);
    // It has an owner from the start: it reports what fails and drops nothing by itself.
    renderer.onContext = (type) => {
      if (renderer === this.current) this.feed({ type });
    };
    return renderer;
  }

  private drawn(renderer: R, outcome: DrawOutcome) {
    if (outcome === 'failed' || outcome === 'layer-failed') {
      this.failure = renderer.failure;
      return this.feed({ type: outcome === 'failed' ? 'drawFailed' : 'attachFailed' });
    }
    if (outcome !== 'ok' || !this.running || renderer.pictureLost) return;
    this.feed({ type: 'drawOk' });
    // The picture is whole: the frozen copy goes in this same task.
    if (this.repair.step) this.feed({ type: 'tryOk' });
    if (this.repair.holding || !renderer.rendered) return;
    // A newly built held picture does not wait, unless copying has just failed.
    const due = renderer.rendered === 'held' && !this.copyFailed;
    if (due || this.env.now() >= this.nextCopy) this.copy(renderer);
  }

  /**
   * Call in the same task as a render: a shown WebGL canvas reads empty. It never throws: a copy
   * that fails is noted and the last good one stays.
   */
  private copy(renderer: R) {
    const source = renderer.app.canvas;
    if (!source.width || !source.height) return;
    const start = this.env.now();
    let copied: HTMLCanvasElement | undefined;
    try {
      const canvas = (this.spare ??= this.env.createCanvas());
      canvas.className = 'frozen-picture';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.width = Math.ceil(source.width / 2);
      canvas.height = Math.ceil(source.height / 2);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no 2D context');
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      copied = canvas;
    } catch (error) {
      console.warn('the picture could not be copied', error);
    }
    const now = this.env.now(),
      cost = now - start;
    this.copyFailed = !copied;
    this.nextCopy =
      now + Math.min(COPY_PAUSE_MAX_MS, Math.max(COPY_PAUSE_MIN_MS, cost * COPY_COST_FACTOR));
    if (!copied) return;
    copied.dataset.copyMs = cost.toFixed(2);
    const before = this.still;
    this.still = copied;
    this.spare = before;
    // On the page only after `freeze`: the new one takes its place.
    if (before?.parentNode) {
      before.remove();
      this.options.host.appendChild(copied);
    }
  }

  private visibility() {
    if (!this.env.hidden()) return this.feed({ type: 'visible' });
    // First, so that nothing a copy does can keep the repair from hearing of it.
    this.feed({ type: 'hidden' });
    // The usual moment a phone takes the context: the copy is made while it is there.
    if (!this.repair.holding && this.present() && this.current) this.copy(this.current);
  }

  private feed(event: RepairEvent) {
    if (!this.running) return;
    const was = this.repair.holding;
    const commands = this.repair.handle(event, this.env.now());
    if (event.type === 'lost' || event.type === 'restored')
      logLine(`graphics context ${event.type}`, this.env.now());
    if (!was && this.repair.holding) logLine('picture broken, run held', this.env.now());
    for (const command of commands)
      logLine(
        `repair: ${command.type}${command.type === 'start' ? ` step ${command.step}` : ''}`,
        this.env.now(),
      );
    // At the start there is no picture to freeze, and nothing has been played that needs saving.
    if (!was && this.repair.holding && !this.starting) {
      if (this.still) this.options.host.appendChild(this.still);
      this.options.onHold?.();
    }
    for (const command of commands) this.obey(command);
    this.arm();
  }

  private obey(command: RepairCommand) {
    switch (command.type) {
      case 'healthy':
        this.still?.remove();
        this.release();
        this.hadLayer = this.current?.photoreal ?? false;
        if (this.starting) {
          this.starting = false;
          this.options.onStarted?.();
        } else this.options.onHealthy?.();
        break;
      case 'giveUp':
        this.running = false;
        this.drop();
        this.release();
        this.options.onCannotStart?.(this.failure);
        break;
      case 'crash':
        this.options.onCrash?.();
        break;
      case 'cleanUp':
        this.drop();
        this.release();
        break;
      case 'start':
        if (command.step === 'B') void this.rebuild();
        else
          try {
            this.current?.reattach();
          } catch (error) {
            console.warn('the photoreal layer could not be attached again', error);
            this.failure = error;
            this.feed({ type: 'attachFailed' });
          }
    }
  }

  private arm() {
    this.disarm?.();
    this.disarm = undefined;
    if (this.destroyed) return;
    const wait = this.repair.nextWake(this.env.now());
    if (wait !== null) this.disarm = this.env.later(() => this.feed({ type: 'tick' }), wait);
  }

  private release() {
    this.unblock?.();
    this.unblock = undefined;
  }

  /** Nothing of the renderers is left, the one still starting included. */
  private drop() {
    this.dropped++;
    const gone = [this.current, this.building];
    this.current = this.building = undefined;
    for (const renderer of gone) {
      if (!renderer) continue;
      renderer.onContext = undefined;
      try {
        this.options.detached?.(renderer);
        renderer.destroy();
      } catch (error) {
        console.warn('a renderer could not be taken down whole', error);
      }
    }
  }

  /**
   * Step B: a new renderer and canvas for the same World, after the old one is gone. A repair takes
   * the other graphics contexts away (`block`); the first renderer of a start leaves them.
   */
  private async rebuild(block = true) {
    this.drop();
    this.release();
    const attempt = this.dropped;
    try {
      if (block) this.unblock = this.options.block?.();
      // A context that is being made this moment lets go first: never two beside the new one.
      const wait = block ? this.options.settled?.() : null;
      if (wait) {
        await wait;
        if (attempt !== this.dropped) return;
      }
      const renderer = this.make();
      this.building = renderer;
      await renderer.init(this.options.host, this.options.settings());
      // Given up meanwhile: `drop` has destroyed it, and `init` then takes down what it made.
      if (attempt !== this.dropped) return;
      this.building = undefined;
      this.current = renderer;
      this.hadLayer = renderer.photoreal;
      // Unseen until whole, like a layer that was attached again. At the start the canvas stays
      // hidden until `show`.
      renderer.unsee();
      if (!this.starting) renderer.showPhotoreal();
      // Over the new canvas until that one has the picture.
      if (this.still?.parentNode) this.options.host.appendChild(this.still);
      this.options.attached?.(renderer);
      if (renderer.contextLost) this.feed({ type: 'lost' });
    } catch (error) {
      if (attempt !== this.dropped) return;
      console.warn('a new renderer could not start', error);
      this.failure = error;
      this.feed({ type: 'tryFailed', reason: 'init' });
    }
  }
}
