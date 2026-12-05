/**
 * Bundled into the page by `pilot.ts`. It lets the playthrough bot's pilot play the shipped
 * app through the same input the player uses: key and pointer events on the game surface.
 * The pilot only reads the world to decide; it never changes it.
 */
import { boxToVisible, viewGeometry, visibleToScreen } from '../../../src/game/core/view-geometry';
import type { Field } from '../../../src/game/core/types';
import type { StageRuntime } from '../../../src/game/services/stage-runtime';
import type { World } from '../../../src/game/simulation/world';
import { PlaythroughPilot } from '../../../tools/playthrough/pilot';

export type PilotKeys = { up: string; down: string; left: string; right: string };
type Stage = Pick<StageRuntime, 'subscribe'>;
type Fiber = { memoizedProps?: { world?: World; stage?: Stage }; return?: Fiber };

/** The shipped app has no debug hook: read the props the game screen was given. */
function gameProps() {
  const host = document.querySelector('.game-canvas');
  if (!host) return {};
  const key = Object.keys(host).find((name) => name.startsWith('__reactFiber$'));
  let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
  for (; fiber; fiber = fiber.return) {
    const { world, stage } = fiber.memoizedProps ?? {};
    if (world && typeof world.step === 'function') return { world, stage };
  }
  return {};
}
const currentWorld = () => gameProps().world;

/**
 * While the bot plays, frame timestamps run `speed` times faster. The stage turns elapsed
 * time into whole simulation frames (at most 100 ms per browser frame), so the game takes
 * more frames per second; the simulation itself stays per-frame and unchanged.
 */
const clock = (() => {
  const request = window.requestAnimationFrame.bind(window),
    realNow = performance.now.bind(performance);
  let speed = 1,
    realBase = realNow(),
    warpedBase = realBase;
  const warped = (now: number) => warpedBase + (now - realBase) * speed;
  // Both clocks a page reads move together, so no reader sees a jump between them.
  window.requestAnimationFrame = (callback) => request((now) => callback(warped(now)));
  performance.now = () => warped(realNow());
  return {
    setSpeed(next: number) {
      const now = realNow();
      warpedBase = warped(now);
      realBase = now;
      speed = next;
    },
  };
})();

class JourneyPilot {
  private pilot = new PlaythroughPilot();
  private piloted?: World;
  private keys: PilotKeys = { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' };
  private held = new Set<string>();
  private firing = false;
  private unsubscribe?: () => void;
  private standStillAfterClears = Infinity;
  private standing = false;
  private runs = new WeakMap<World, number>();
  private runCount = 0;
  private occupied = new WeakSet<Field>();
  private wasCleared = new WeakMap<Field, boolean>();
  private watched?: World;
  private completed = 0;
  private clears: { heldEnemies: boolean }[] = [];

  constructor() {
    const watch = () => {
      requestAnimationFrame(watch);
      this.watch();
    };
    requestAnimationFrame(watch);
  }

  world() {
    return currentWorld();
  }
  /**
   * Simulation frames the current run has played, with a number that names the run. Nothing
   * while no run is on the page, so a missing world never reads as a run that stands still.
   */
  played() {
    const world = currentWorld();
    if (!world) return undefined;
    if (!this.runs.has(world)) this.runs.set(world, ++this.runCount);
    return { run: this.runs.get(world)!, frames: world.stats.frames };
  }
  /** Whether the tank is between two fields. */
  crossing() {
    return !!currentWorld()?.transit;
  }
  /** Whether the pilot has brought the tank to the middle of the cleared field and let go. */
  standsStill() {
    return this.standing;
  }
  /** One entry per field completion seen, telling whether that field held living enemies. */
  fieldClears() {
    return this.clears;
  }
  /**
   * Runs every browser frame, whether or not the bot plays, and before every simulation frame
   * while it plays. When the run's completion count rises, the field that has just turned
   * cleared is the one completed.
   */
  private watch() {
    const world = currentWorld();
    if (!world) return;
    const fields = [world.transit?.next, world.currentWrapper].filter((f): f is Field => !!f);
    for (const field of fields)
      if (field.enemies.some((tank) => !tank.dead)) this.occupied.add(field);
    if (world !== this.watched) {
      this.watched = world;
      this.completed = world.stats.completed;
    }
    if (world.stats.completed > this.completed) {
      this.completed = world.stats.completed;
      const done = fields.find((f) => f.cleared && this.wasCleared.get(f) !== true);
      this.clears.push({ heldEnemies: !!done && this.occupied.has(done) });
    }
    for (const field of fields) this.wasCleared.set(field, field.cleared);
  }
  /**
   * The pilot decides before every simulation frame, as a player's held keys apply to every
   * frame. A slow page runs several frames per browser frame; deciding once per browser frame
   * left the tank steering blind for up to 9 frames, so it took far more hits on CI.
   * With `standStillAfterClears`, the pilot lets go once that many clears are seen, so the
   * tank stays in the field it cleared however late the test notices.
   */
  start(keys: PilotKeys, speed: number, standStillAfterClears = Infinity) {
    this.keys = keys;
    this.standStillAfterClears = standStillAfterClears;
    this.standing = false;
    clock.setSpeed(speed);
    const { stage } = gameProps();
    if (!stage) throw new Error('The pilot found no game stage to play on.');
    this.unsubscribe ??= stage.subscribe({ beforeStep: this.tick });
  }
  stop() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.release();
    clock.setSpeed(1);
  }
  private tick = () => {
    this.watch();
    const world = currentWorld();
    if (world !== this.piloted) {
      this.piloted = world;
      this.pilot = new PlaythroughPilot();
    }
    // Dialogs (upgrade, help, pause) belong to the journey, not to the pilot.
    if (!world || world.mode !== 'playing') return this.release();
    if (this.clears.length >= this.standStillAfterClears) return this.holdInField(world);
    const input = this.pilot.input(world);
    this.key(this.keys.up, input.move.y < 0);
    this.key(this.keys.down, input.move.y > 0);
    this.key(this.keys.left, input.move.x < 0);
    this.key(this.keys.right, input.move.x > 0);
    this.key('Space', input.secondary);
    const host = document.querySelector<HTMLElement>('.game-canvas');
    if (!host) return;
    // The picture is the canvas, which covers the window; the world holds the view it is drawn in.
    const canvas = host.querySelector('canvas');
    if (!canvas) return;
    const zoom = world.viewZoom || 1,
      shown = canvas.getBoundingClientRect();
    // The aim is in pixels of the simulation box; the pointer goes to the visible area.
    const view = viewGeometry({ visible: world.viewArea, zoom }),
      screen = visibleToScreen(view, shown, boxToVisible(view, input.aim));
    const at = { clientX: screen.x, clientY: screen.y };
    this.pointer(host, 'pointermove', at);
    if (input.fire !== this.firing) {
      this.firing = input.fire;
      this.pointer(host, input.fire ? 'pointerdown' : 'pointerup', at);
    }
  };
  /** Letting go near the wall can coast the tank into the next field, so drive to the middle. */
  private holdInField({ player }: World) {
    const gap = Math.hypot(player.x, player.y);
    if (gap < 40) {
      this.standing = true;
      return this.release();
    }
    const x = -player.x / gap,
      y = -player.y / gap;
    this.key(this.keys.up, y < -0.2);
    this.key(this.keys.down, y > 0.2);
    this.key(this.keys.left, x < -0.2);
    this.key(this.keys.right, x > 0.2);
    this.key('Space', false);
    this.ceaseFire();
  }
  private key(code: string, down: boolean) {
    if (down === this.held.has(code)) return;
    if (down) this.held.add(code);
    else this.held.delete(code);
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }),
    );
  }
  private pointer(host: HTMLElement, type: string, at: { clientX: number; clientY: number }) {
    host.dispatchEvent(
      new PointerEvent(type, {
        ...at,
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : this.firing ? 1 : 0,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
      }),
    );
  }
  private release() {
    for (const code of [...this.held]) this.key(code, false);
    this.ceaseFire();
  }
  private ceaseFire() {
    const host = document.querySelector<HTMLElement>('.game-canvas');
    if (this.firing && host) {
      this.firing = false;
      this.pointer(host, 'pointerup', { clientX: 0, clientY: 0 });
    }
    this.firing = false;
  }
}

(window as unknown as { __soapTankJourneyPilot: JourneyPilot }).__soapTankJourneyPilot =
  new JourneyPilot();
