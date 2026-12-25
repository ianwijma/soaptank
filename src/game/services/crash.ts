/**
 * The crash pop-up's state (photoreal-only spec, section 4b; decisions 282 and 283), outside React
 * and outside the game's page part, so that it stays when that one is gone. Three places report a
 * crash: the repair (10 s), the game loop and the error boundary. The shell and the viewport fill
 * in what only they can do.
 */
import {
  buildCrashReport,
  CRASH_STACK_MAX,
  fitCrash,
  type CrashKind,
  type CrashRepairLog,
} from '../core/crash-report';
import type { FeedbackDetailsInput } from '../core/feedback-details';
import type { FeedbackFileSet } from './feedback-files';
import { lastHidden, logLine, logLines } from './game-log';
import type { RunKeeper, SaveState } from './run-saves';

export interface CrashShell {
  /** Whether a rule step was running: the world may be half changed. */
  stepRunning(): boolean;
  /** Saves the run at once; returns what is stored of it, and calls `changed` when that changes. */
  saveRun(changed: () => void): () => SaveState;
  /** The run is never saved again; the last good save stays. Returns what is stored of it. */
  disableSaving(changed: () => void): () => SaveState;
  /** The game's part of the report, as it is now. */
  facts(): {
    details: FeedbackDetailsInput;
    randomState?: number;
    /** The tank code is made a moment later. */
    tankCode?: Promise<string>;
  };
  /** The picture, the save and the run, as the Feedback dialog sends them. */
  files(): Promise<FeedbackFileSet>;
}

export interface CrashViewport {
  /** Keeps the last picture on screen, over the game's canvas. */
  freeze(): void;
  repairLog(): CrashRepairLog;
  /** The graphics chip's name, when it was read. */
  chip(): string | undefined;
}

export interface CrashInput {
  kind: CrashKind;
  error?: unknown;
  /** The player went on: lets the run go. */
  goOn?: () => void;
}

export interface CrashState {
  /** Counts the crashes: another one opens a pop-up of its own. */
  id: number;
  kind: CrashKind;
  /** The repair succeeded after all. */
  recovered: boolean;
  sent: boolean;
  save: SaveState;
  /** Taken at the moment of the crash; the same objects for as long as the pop-up is open. */
  details: FeedbackDetailsInput;
  files: Promise<FeedbackFileSet>;
}

type Saving = Pick<RunKeeper, 'holdSave' | 'switchOff' | 'saveState' | 'onStored'>;

/** `saveRun` and `disableSaving` for the run of `keeper`, if one is saved at all. */
export function runSaving(
  keeper: () => Saving | null,
): Pick<CrashShell, 'saveRun' | 'disableSaving'> {
  const run = (changed: () => void, act: (keeper: Saving) => void) => {
    const current = keeper();
    if (!current) return () => 'none' as const;
    current.onStored = changed;
    act(current);
    return () => current.saveState;
  };
  return {
    saveRun: (changed) => run(changed, (current) => current.holdSave()),
    disableSaving: (changed) => run(changed, (current) => current.switchOff()),
  };
}

export function createCrashStore(
  clock: () => number = () => performance.now(),
  visible: () => boolean = () => document.visibilityState !== 'hidden',
) {
  let state: CrashState | null = null,
    shell: CrashShell | undefined,
    viewport: CrashViewport | undefined,
    goOn: (() => void) | undefined,
    saveState: () => SaveState = () => 'none',
    count = 0;
  const listeners = new Set<() => void>();
  const set = (next: CrashState | null) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const patch = (change: Partial<CrashState>) => {
    if (state) set({ ...state, ...change });
  };
  const saved = () => {
    const save = saveState();
    if (state && state.save !== save) patch({ save });
  };
  /** Nothing here may keep the pop-up from opening. */
  function attempt<T>(read: () => T): T | undefined {
    try {
      return read();
    } catch (error) {
      console.warn('part of the crash report could not be made', error);
      return undefined;
    }
  }
  function close() {
    const go = goOn;
    goOn = undefined;
    set(null);
    go?.();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => state,
    shell(part: CrashShell) {
      shell = part;
      return () => {
        if (shell === part) shell = undefined;
      };
    },
    viewport(part: CrashViewport) {
      viewport = part;
      return () => {
        if (viewport === part) viewport = undefined;
      };
    },
    report({ kind, error, goOn: letGo }: CrashInput) {
      const save = shell
        ? attempt(() =>
            shell!.stepRunning() ? shell!.disableSaving(saved) : shell!.saveRun(saved),
          )
        : undefined;
      if (save) saveState = save;
      logLine(`crash: ${kind}`, clock());
      if (state) {
        // A later fault only adds to the log. But without a loop or a page there is no repair to
        // wait for: only a reload helps.
        if (kind !== 'repair' && state.kind === 'repair') patch({ kind, recovered: false });
        saved();
        return;
      }
      goOn = letGo;
      attempt(() => viewport?.freeze());
      const files =
        attempt(() => shell?.files()) ?? Promise.resolve({ files: {}, leftOut: [] as never[] });
      const game = attempt(() => shell?.facts());
      const hidden = lastHidden();
      const details = buildCrashReport(
        {
          kind,
          error,
          repair: attempt(() => viewport?.repairLog()),
          sinceStart: clock(),
          sinceHidden: hidden === null ? null : clock() - hidden,
          visible: visible(),
          randomState: game?.randomState,
          log: logLines(),
        },
        game?.details ?? { build: { version: 'unknown' } },
        attempt(() => viewport?.chip()),
      );
      void game?.tankCode?.then(
        (code) => {
          details.tank = { ...details.tank, code };
        },
        () => {},
      );
      set({
        id: ++count,
        kind,
        recovered: false,
        sent: false,
        save: saveState(),
        details,
        files,
      });
    },
    /** React tells the component stack after the report was made. */
    componentStack(stack: string) {
      if (state?.details.crash && state.kind === 'page')
        state.details.crash = fitCrash({
          ...state.details.crash,
          componentStack: stack.slice(0, CRASH_STACK_MAX),
        });
    },
    /** The picture is whole again. */
    healthy() {
      if (state?.kind === 'repair') patch({ recovered: true });
    },
    /** It broke again while "The game works again" showed. */
    broke() {
      if (state?.kind === 'repair' && state.recovered) patch({ recovered: false });
    },
    sent() {
      patch({ sent: true });
    },
    /** "Continue". */
    continue() {
      if (state?.recovered) close();
    },
    /** The game that was repaired is gone: its pop-up and its hold go with it. */
    gone() {
      if (state?.kind === 'repair') close();
    },
  };
}

export type CrashStore = ReturnType<typeof createCrashStore>;

/** This page's crash pop-up. */
export const crashStore = createCrashStore();
