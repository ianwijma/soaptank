/*
 * The mark of a failed start (`docs/photoreal-only-spec.md`, section 2, "Try again"). A start that
 * cannot work shows "Try again"; when the attempt runs again (the button, or a reload of the tab) and
 * fails again, the screen also allows a report. So the first failure leaves a mark, and a failure
 * that finds its own mark is a failed retry.
 *
 * `sessionStorage['soaptank.start-failed']` holds which attempt failed: `device` (the check when the
 * game opens) or `run` (the start of a run). A reload in the same tab keeps it; closing the tab or
 * the app forgets it. Success of the same attempt clears it. Where there is no storage the mark lives
 * in memory only.
 */

export type StartAttempt = 'device' | 'run';

export const START_FAILED_KEY = 'soaptank.start-failed';

const isAttempt = (value: unknown): value is StartAttempt => value === 'device' || value === 'run';

export class StartFailureMark {
  private memory: StartAttempt | null = null;

  /** `storage` is the tab's `sessionStorage`; a test brings its own. */
  constructor(
    private readonly storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
  ) {}

  /** Which attempt failed last, or null. */
  failed(): StartAttempt | null {
    try {
      const value = this.storage()?.getItem(START_FAILED_KEY);
      if (isAttempt(value)) return value;
    } catch {
      // Blocked storage: the memory holds it.
    }
    return this.memory;
  }

  /**
   * Notes that `attempt` failed. Answers whether this is a failed retry: the attempt had already
   * failed before. Another attempt's mark is replaced and is not a retry of this one.
   */
  recordFailure(attempt: StartAttempt): boolean {
    const retried = this.failed() === attempt;
    this.memory = attempt;
    try {
      this.storage()?.setItem(START_FAILED_KEY, attempt);
    } catch {
      // Memory only.
    }
    return retried;
  }

  /** The attempt worked: its mark goes. The mark of another attempt stays. */
  recordSuccess(attempt: StartAttempt) {
    if (this.failed() !== attempt) return;
    this.memory = null;
    try {
      this.storage()?.removeItem(START_FAILED_KEY);
    } catch {
      // Memory only.
    }
  }
}

/**
 * Why the last start failed, kept for the loading report (`core/loading-report.ts`). A device check
 * that failed leaves its shader log and graphics chip name; a thrown error (the artwork) leaves the
 * error itself and the chip the check had read. Kept until an attempt works.
 */
export interface StartError {
  /** `device`: the check said no. `thrown`: something threw after it. */
  kind: 'device' | 'thrown';
  /** The thrown error; null for a failed device check. */
  error: unknown;
  /** WebGL2 context made (false for a thrown error before any check). */
  webgl2: boolean;
  /** The film shader compiled and linked; undefined when no check got that far. */
  shader?: boolean;
  /** The film shader's log, cut by the check; empty when there is none. */
  shaderLog: string;
  /** The name of the graphics chip, or an empty string. */
  renderer: string;
}

/** The parts of a device check's result that the report needs. */
export interface DeviceCheckFacts {
  webgl2: boolean;
  shader: boolean;
  shaderLog: string;
  renderer: string;
}

/** What the device check read when the game opened, for a report from a run that will not start. */
export const deviceRead: { facts: DeviceCheckFacts | null } = { facts: null };

export const deviceStartError = (result: DeviceCheckFacts): StartError => ({
  kind: 'device',
  error: null,
  webgl2: result.webgl2,
  shader: result.shader,
  shaderLog: result.shaderLog,
  renderer: result.renderer,
});

/** `device` is what the check read before the error, when it passed. */
export const thrownStartError = (error: unknown, device?: DeviceCheckFacts): StartError => ({
  kind: 'thrown',
  error,
  webgl2: device?.webgl2 ?? false,
  shader: device?.shader,
  shaderLog: device?.shaderLog ?? '',
  renderer: device?.renderer ?? '',
});

/** The mark of this tab. */
export const startFailureMark = new StartFailureMark(() =>
  typeof sessionStorage === 'undefined' ? null : sessionStorage,
);
