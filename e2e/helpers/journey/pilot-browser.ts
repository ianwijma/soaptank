/**
 * Bundled into the page by `pilot.ts`. It lets the playthrough bot's pilot play the shipped
 * app through the same input the player uses: key and pointer events on the game surface.
 * The pilot only reads the world to decide; it never changes it.
 */
import { STAGE } from '../../../src/game/core/constants';
import type { Field } from '../../../src/game/core/types';
import type { World } from '../../../src/game/simulation/world';
import { PlaythroughPilot } from '../../../tools/playthrough/pilot';

export type PilotKeys = { up: string; down: string; left: string; right: string };
type Fiber = { memoizedProps?: { world?: World }; return?: Fiber };

/** The shipped app has no debug hook: read the world the game screen was given. */
function currentWorld(): World | undefined {
  const host = document.querySelector('.game-canvas');
  if (!host) return undefined;
  const key = Object.keys(host).find((name) => name.startsWith('__reactFiber$'));
  let fiber = key ? (host as unknown as Record<string, Fiber>)[key] : undefined;
  for (; fiber; fiber = fiber.return) {
    const world = fiber.memoizedProps?.world;
    if (world && typeof world.step === 'function') return world;
  }
  return undefined;
}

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
  private frame = 0;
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
  /** Simulation frames the current run has played. */
  frames() {
    return currentWorld()?.stats.frames;
  }
  /** One entry per field completion seen, telling whether that field held living enemies. */
  fieldClears() {
    return this.clears;
  }
  /**
   * Runs every browser frame, whether or not the bot plays. When the run's completion count
   * rises, the field that has just turned cleared is the one completed.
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
  start(keys: PilotKeys, speed: number) {
    this.keys = keys;
    clock.setSpeed(speed);
    if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }
  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.release();
    clock.setSpeed(1);
  }
  private tick = () => {
    this.frame = requestAnimationFrame(this.tick);
    const world = currentWorld();
    if (world !== this.piloted) {
      this.piloted = world;
      this.pilot = new PlaythroughPilot();
    }
    // Dialogs (upgrade, help, pause) belong to the journey, not to the pilot.
    if (!world || world.mode !== 'playing') return this.release();
    const input = this.pilot.input(world);
    this.key(this.keys.up, input.up);
    this.key(this.keys.down, input.down);
    this.key(this.keys.left, input.left);
    this.key(this.keys.right, input.right);
    this.key('Space', input.secondary);
    const host = document.querySelector<HTMLElement>('.game-canvas');
    if (!host) return;
    const zoom = world.viewZoom || 1,
      box = host.getBoundingClientRect();
    const x = STAGE.cx + (input.aim.x - STAGE.cx) * zoom,
      y = STAGE.cy + (input.aim.y - STAGE.cy) * zoom;
    const at = {
      clientX: box.left + (x * box.width) / STAGE.width,
      clientY: box.top + (y * box.height) / STAGE.height,
    };
    this.pointer(host, 'pointermove', at);
    if (input.fire !== this.firing) {
      this.firing = input.fire;
      this.pointer(host, input.fire ? 'pointerdown' : 'pointerup', at);
    }
  };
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
