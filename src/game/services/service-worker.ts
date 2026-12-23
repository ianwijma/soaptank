import { buildInfo } from '../../components/build-info';

/** How often a page that stays open asks the server for a new worker. */
const CHECK_EVERY = 60 * 60 * 1000;
/** The name of a window that was loaded again for a version, before that version. */
const RELOADED_FOR = 'soaptank-update:';

/**
 * The browser side of the worker that lets the built game load without a network (`src/app/sw.js`):
 * it registers it, and knows when a newer version is ready. Nothing here reloads the page unless
 * `apply` is called. Not under `next dev`. The game does not depend on any of it: where the worker
 * cannot be registered, the game loads from the network as before.
 */
export class AppUpdate {
  /** A newer version waits, or has already taken over from the one this page was loaded with. */
  ready = false;
  /**
   * The build of the worker that is offered, as that worker reports it; '' until it has, and
   * where it never does. Only a known version can be dismissed.
   */
  version = '';
  private offered: ServiceWorker | null = null;
  private registration: ServiceWorkerRegistration | undefined;
  private applying = false;
  private listeners = new Set<() => void>();

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Register and watch; returns the way to stop. */
  start() {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return () => {};
    const container = navigator.serviceWorker;
    const stopped = new AbortController();
    const { signal } = stopped;
    // The first visit's worker takes the page too: only a change from one worker to another
    // means this page is old.
    let controller = container.controller;
    container.addEventListener(
      'controllerchange',
      () => {
        if (this.applying) this.reload();
        else if (controller) this.markReady(container.controller);
        else container.controller?.postMessage('version');
        controller = container.controller;
      },
      { signal },
    );
    // A worker says which build it is: the offered one, or the one in charge.
    container.addEventListener(
      'message',
      (event) => {
        const { version, build } = (event.data ?? {}) as { version?: unknown; build?: unknown };
        if (typeof version !== 'string' || !version) return;
        if (!this.ready && event.source === container.controller && this.isOther(version, build)) {
          this.ready = true;
          this.offered = container.controller;
        }
        if (!this.ready || event.source !== this.offered) return;
        this.version = version;
        this.notify();
      },
      { signal },
    );
    // Another window's reload may have changed the worker in charge after this page came from the
    // old one, but before this listened: no change is seen then, so the worker is asked.
    controller?.postMessage('version');
    // The worker removes an older build's files once no window runs it. It cannot see a window
    // close, so it is asked when a page loads, comes back, or has been open for a while.
    const tidy = () => this.registration?.active?.postMessage('tidy');
    // The frame never navigates, so the browser would not look for a new worker by itself.
    const check = () => {
      tidy();
      this.check();
    };
    const timer = window.setInterval(check, CHECK_EVERY);
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') check();
      },
      { signal },
    );
    // `updateViaCache: 'none'`: a new build is never hidden by a cached copy of the worker.
    container
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        // Nothing comes back where something else has blocked workers.
        if (!registration || signal.aborted) return;
        this.registration = registration;
        // On a first visit nothing is active while the worker waits: that is no update.
        const look = () => {
          if (registration.waiting && registration.active) this.markReady(registration.waiting);
        };
        const watch = () =>
          registration.installing?.addEventListener('statechange', look, { signal });
        registration.addEventListener('updatefound', watch, { signal });
        watch();
        look();
        tidy();
      })
      .catch(() => {});
    return () => {
      stopped.abort();
      window.clearInterval(timer);
    };
  }

  /** Ask the server for a newer version now; `ready` says when it is there. */
  check() {
    void this.registration?.update().catch(() => {});
    // And the worker in charge which build it is, in case its first answer was lost.
    if (this.registration && !this.ready)
      navigator.serviceWorker.controller?.postMessage('version');
  }

  /**
   * The player's reload, or the start screen's when it is stuck (`takesUpdateAtStart`): let the
   * waiting worker take over, then load its version.
   */
  apply() {
    const waiting = this.registration?.waiting;
    // Already taken over, for instance by a reload in another window.
    if (!waiting) return this.reload();
    this.applying = true;
    waiting.postMessage('skip-waiting');
  }

  /**
   * Loads the page again, for the offered version. The window's name keeps which one that was: it
   * outlives the reload and needs no storage.
   */
  private reload() {
    if (this.version) window.name = RELOADED_FOR + this.version;
    window.location.reload();
  }

  /**
   * Whether the worker in charge is of another build than this page. Not when the page was already
   * loaded again for that version and still differs: that could go on for ever.
   */
  private isOther(version: string, build: unknown) {
    const own = buildInfo().buildTime;
    return (
      typeof build === 'string' &&
      build !== '' &&
      own !== undefined &&
      build !== own &&
      window.name !== RELOADED_FOR + version
    );
  }

  /**
   * The page may not be reloaded any more: a takeover that is still on its way only marks the
   * update as ready, and the player is offered the reload again later.
   */
  cancel() {
    this.applying = false;
  }

  /**
   * A version is ready: the notice shows at once, and the dialog once the worker has said which
   * build it is. A different worker than before is a new version, which asks again.
   */
  private markReady(worker: ServiceWorker | null) {
    if (this.ready && worker === this.offered) return;
    this.ready = true;
    this.offered = worker;
    this.version = '';
    this.notify();
    worker?.postMessage('version');
  }

  private notify() {
    for (const listener of this.listeners) listener();
  }
}
