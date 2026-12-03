/** One unit of loading work. */
export interface LoadStep {
  label: string;
  run: () => void | Promise<void>;
}

/** Decides when the load hands the main thread back to the browser. */
export interface LoadPacer {
  /** Called after every step. Resolves at once while the time budget lasts. */
  tick(): Promise<void>;
  /** Hands the thread back now, whatever the budget says. */
  yieldNow(): Promise<void>;
}

/** Hand the thread back with a task, so the browser can run React's update and paint the bar. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Yields once `budgetMs` of work has passed since the last yield (about one frame). */
export function timePacer(
  budgetMs = 12,
  now: () => number = () => performance.now(),
  yieldTask: () => Promise<void> = nextTask,
): LoadPacer {
  let last = now();
  const yieldNow = async () => {
    await yieldTask();
    last = now();
  };
  return { yieldNow, tick: () => (now() - last >= budgetMs ? yieldNow() : Promise.resolve()) };
}

/**
 * Runs the steps in order and reports progress over all of them: `done / steps.length`, so the
 * total is known before the first step. It reports 0 first (and yields so that is painted), then
 * once after each step, ending with exactly 1. The label is that of the step about to run, or of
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
  await pacer.yieldNow();
  for (const [i, step] of steps.entries()) {
    if (stop?.()) break;
    await step.run();
    report(i + 1);
    await pacer.tick();
  }
  return reports;
}
