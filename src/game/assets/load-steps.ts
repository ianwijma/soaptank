/** One unit of loading work. */
export interface LoadStep {
  label: string;
  run: () => void | Promise<void>;
}

/** Decides when the load hands the main thread back to the browser. */
export interface LoadPacer {
  /** Called after every step. Resolves at once while the time budget lasts. */
  tick(): Promise<void>;
  /** Waits for a frame and then a task, so what was just reported can be painted. */
  paint(): Promise<void>;
}

/** The browser globals a task yield is built from. */
export interface YieldScope {
  scheduler?: { yield?: () => Promise<void> };
  MessageChannel: typeof MessageChannel;
}

/**
 * Hands the thread back so the browser can run React's update and repaint. Neither way is
 * throttled like a timer is in a background tab: `scheduler.yield`, else a message post.
 */
export function nextTask(scope: YieldScope = globalThis as unknown as YieldScope): Promise<void> {
  if (scope.scheduler?.yield) return scope.scheduler.yield();
  return new Promise<void>((resolve) => {
    const { port1, port2 } = new scope.MessageChannel();
    port1.onmessage = () => {
      port1.close();
      port2.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

const pageHidden = () => typeof document !== 'undefined' && document.hidden;

/** The next animation frame. A hidden page gets none, so hiding the page ends the wait too. */
const nextFrame = () =>
  new Promise<void>((resolve) => {
    const done = () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', done);
      resolve();
    };
    const frame = requestAnimationFrame(done);
    document.addEventListener('visibilitychange', done);
  });

/**
 * Yields once `budgetMs` of work has passed since the last yield (about one frame). A hidden
 * page never yields: nobody can see the bar, and the load should finish as fast as it can.
 */
export function timePacer(
  budgetMs = 12,
  now: () => number = () => performance.now(),
  yieldTask: () => Promise<void> = nextTask,
  hidden: () => boolean = pageHidden,
  frame: () => Promise<void> = nextFrame,
): LoadPacer {
  let last = now();
  const yieldNow = async () => {
    if (hidden()) return;
    await yieldTask();
    last = now();
  };
  return {
    tick: () => (now() - last >= budgetMs ? yieldNow() : Promise.resolve()),
    paint: async () => {
      if (hidden()) return;
      await frame();
      await yieldNow();
    },
  };
}

/**
 * Runs the steps in order and reports progress over all of them: `done / steps.length`, so the
 * total is known before the first step. It reports 0 first (and waits for a frame of a visible
 * page, so the browser can paint it), then once after each step, ending with exactly 1. The label is that of the step about to run, or of
 * the last one at the end. Returns the number of reports it made.
 */
export async function runLoadSteps(
  steps: readonly LoadStep[],
  onProgress: (n: number, label: string) => void,
  pacer: LoadPacer = timePacer(),
  /** Checked before every step: true ends the run early, without a final report. */
  stop?: () => boolean,
): Promise<number> {
  let reports = 0;
  const report = (done: number) => {
    reports++;
    onProgress(done / steps.length, steps[Math.min(done, steps.length - 1)]?.label ?? '');
  };
  if (!steps.length) return 0;
  report(0);
  await pacer.paint();
  for (const [i, step] of steps.entries()) {
    if (stop?.()) break;
    await step.run();
    report(i + 1);
    await pacer.tick();
  }
  return reports;
}
