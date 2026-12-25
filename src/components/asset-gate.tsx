'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AssetPack } from '@/game/assets/asset-pack';
import {
  LOADING_WORDS,
  loadingFraction,
  loadingView,
  stuckRounds,
  type LoadingPhase,
} from '@/game/core/loading-state';
import type { LoadingReportFacts } from '@/game/core/loading-report';
import { startLook } from '@/game/render/look';
import { FOCUS_FALLBACK_ATTRIBUTE } from './focus-return';
import { LoadingAnnouncer, LoadingBackdrop, LoadingScreen } from './loading-screen';
import { photorealFiles, photorealRetryDelay } from '@/game/services/photoreal-files';
import { expirePreviewStorage } from '@/game/services/preview-expiry';
import { PROFILE_CHANGED, startOneProfile, type PlayChoice } from '@/game/services/profile-slots';
import {
  deviceRead,
  deviceStartError,
  startFailureMark,
  thrownStartError,
  type DeviceCheckFacts,
  type StartError,
} from '@/game/services/start-failure';

/** "Try again" stays busy at least this long (ms), so a quick second failure is seen as a new try. */
const TRY_AGAIN_MIN_MS = 500;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Resolves after `ms`, or at once when the browser reports `online`. */
function sleepUntilOnline(ms: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('online', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener('online', done);
  });
}

/**
 * The device check lives in the photoreal code; a chunk that does not load is asked for again, as
 * the files are (1, 2, 4, 8, 16, then every 30 s, and at once when the connection is back). Every
 * failure is told to `onFailure` (how many so far), so the screen can say what is wrong: a chunk
 * that never loads (a 404) is not a silent loop.
 */
async function loadDeviceCheck(onFailure: (failures: number) => void) {
  for (let failed = 0; ; failed++) {
    try {
      return await startLook.importDeviceCheck();
    } catch {
      onFailure(failed + 1);
      await sleepUntilOnline(photorealRetryDelay(failed));
    }
  }
}

/** Resolves when the page is shown (at once when it is). */
function whenVisible() {
  if (document.visibilityState !== 'hidden') return Promise.resolve();
  return new Promise<void>((resolve) => {
    const listener = () => {
      if (document.visibilityState === 'hidden') return;
      document.removeEventListener('visibilitychange', listener);
      resolve();
    };
    document.addEventListener('visibilitychange', listener);
  });
}

/**
 * The start screen. Loading starts when the game opens, with no tap (decision 277): the device
 * check, then every photoreal file, then the artwork. Play shows when all of it is in, and opens the
 * menu at once (`onReady` gets the artwork). There is no time limit; the only way to fail is the
 * device check (or the artwork), which ends in "cannot start" with Try again (decision 279).
 *
 * `onReady` gets the choice made when Play was pressed, whatever another tab does meanwhile, and
 * answers with the reason when that profile can no longer be played; Play then shows again, and the
 * artwork stays.
 */
export function AssetGate({
  onReady,
  onReport,
  onStuck,
}: {
  onReady: (pack: AssetPack, choice: PlayChoice) => string | null;
  /**
   * "Report a problem" was pressed: what the screen knows, for the report form. The form is the
   * shell's (it opens over the stage, as the game's own Feedback form does).
   */
  onReport: (facts: LoadingReportFacts) => void;
  /**
   * How stuck the start is (`stuckRounds`): the files may be gone because the server has a newer
   * version, which the shell then looks for and takes. 0 when loading goes on.
   */
  onStuck: (rounds: number) => void;
}) {
  const [phase, setPhase] = useState<LoadingPhase>('checking'),
    [retried, setRetried] = useState(false),
    [filesFraction, setFilesFraction] = useState(0),
    [artworkFraction, setArtworkFraction] = useState(0),
    [failedRounds, setFailedRounds] = useState(0),
    [looked, setLooked] = useState(false),
    // Failed loads of the device check's own chunk, and failed starts (also the same one again):
    // the second is what makes a screen reader say "cannot start" once more.
    [chunkFailures, setChunkFailures] = useState(0),
    [startFailures, setStartFailures] = useState(0),
    [online, setOnline] = useState(true),
    [elapsedMs, setElapsedMs] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pack = useRef<AssetPack | null>(null),
    running = useRef(false),
    startedAt = useRef(0),
    playButton = useRef<HTMLButtonElement>(null),
    // Why the last attempt failed, for the report. Kept until an attempt works.
    startError = useRef<StartError | null>(null),
    // What the last device check read (null until one has run), for the report.
    deviceFacts = useRef<DeviceCheckFacts | null>(null),
    // Attempts that failed again after a first failure, on this page (a reload starts at 0).
    failedRetries = useRef(0);

  /** One failed attempt: the mark, the screen's words and the count the report holds. */
  const failed = useCallback(() => {
    const again = startFailureMark.recordFailure('device');
    if (again) failedRetries.current++;
    setRetried(again);
    setStartFailures((n) => n + 1);
    setPhase('cannot-start');
  }, []);

  /** One opening attempt: device check, files, artwork. Never two at once. */
  const attempt = useCallback(
    async (retrying: boolean) => {
      if (running.current) return;
      running.current = true;
      startedAt.current = Date.now();
      setElapsedMs(0);
      // A press of Try again keeps the cannot-start screen (and its busy button) until it is decided.
      if (!retrying) setPhase('checking');
      setChunkFailures(0);
      let device: DeviceCheckFacts | undefined;
      try {
        const { checkDevice } = await loadDeviceCheck(setChunkFailures);
        setChunkFailures(0);
        let result = checkDevice();
        // A page that was hidden meanwhile is not a failed attempt: it runs again on return.
        while (!result.ok && document.visibilityState === 'hidden') {
          await whenVisible();
          result = checkDevice();
        }
        device = result;
        // Kept whenever the check has run, so a slow load reports what it read too.
        deviceFacts.current = deviceRead.facts = result;
        if (!result.ok) {
          // The files are not downloaded for a device that cannot start. Its shader log and chip name
          // are kept for the report.
          startError.current = deviceStartError(result);
          failed();
          return;
        }
        setPhase('files');
        await startLook.loadFiles();
        setPhase('artwork');
        pack.current ??= await AssetPack.build((n) => setArtworkFraction(n));
        startFailureMark.recordSuccess('device');
        startError.current = null;
        setPhase('ready');
      } catch (error) {
        // The artwork could not be made: the same screen as a device that cannot start. The error is
        // kept (for the report) and logged (the feedback details list the console's errors).
        startError.current = thrownStartError(error, device);
        console.error('The game could not start.', error);
        failed();
      } finally {
        running.current = false;
      }
    },
    [failed],
  );

  useEffect(() => {
    const show = () => {
      const progress = photorealFiles.progress;
      setFilesFraction(progress.totalBytes ? progress.loadedBytes / progress.totalBytes : 1);
      setFailedRounds(progress.failedRounds);
      // Every file in memory is "looked at" too, but then nothing needs the network: the loader is
      // only tidying its storage, and the screen is about to leave the files.
      setLooked(progress.looked && !progress.done);
    };
    show();
    const stop = photorealFiles.subscribe(show);
    const connection = () => setOnline(navigator.onLine !== false);
    connection();
    window.addEventListener('online', connection);
    window.addEventListener('offline', connection);
    void attempt(false);
    return () => {
      stop();
      window.removeEventListener('online', connection);
      window.removeEventListener('offline', connection);
    };
  }, [attempt]);

  // The seconds waited, for "taking long" (15 s).
  const waiting = phase !== 'ready' && phase !== 'cannot-start';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setElapsedMs(Date.now() - startedAt.current), 1000);
    return () => clearInterval(timer);
  }, [waiting]);

  async function tryAgain() {
    if (busy) return;
    setBusy(true);
    const pressed = Date.now();
    await attempt(true);
    await sleep(Math.max(0, TRY_AGAIN_MIN_MS - (Date.now() - pressed)));
    setBusy(false);
  }

  /** What the screen knows now: the report form's `loading` group is made from it. */
  function report() {
    const progress = photorealFiles.progress;
    onReport({
      state: view.state,
      loadedBytes: progress.loadedBytes,
      totalBytes: progress.totalBytes,
      filesDone: progress.filesDone,
      fileCount: progress.fileCount,
      failedFiles: photorealFiles.failingFiles(),
      failedRetries: retried ? Math.max(1, failedRetries.current) : 0,
      elapsedMs: Date.now() - startedAt.current,
      online: navigator.onLine !== false,
      storage: photorealFiles.storage,
      startError: startError.current,
      device: deviceFacts.current && {
        webgl2: deviceFacts.current.webgl2,
        shader: deviceFacts.current.shader,
        shaderLog: deviceFacts.current.shaderLog,
        renderer: deviceFacts.current.renderer,
      },
    });
  }

  function play() {
    const ready = pack.current;
    if (!ready) return;
    setError('');
    // Preview builds: saves older than 7 days are cleared before the profile or a run is read.
    expirePreviewStorage();
    const started = startOneProfile();
    if (!started.ok) {
      setError(
        started.reason === PROFILE_CHANGED
          ? 'The profile changed in another tab. Press Play again.'
          : started.reason,
      );
      return;
    }
    try {
      const problem = onReady(ready, started.choice);
      if (problem)
        setError(
          problem === PROFILE_CHANGED
            ? 'The profile changed in another tab. Press Play again.'
            : problem,
        );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to start the game.');
    }
  }

  // Keyboard focus: Try again keeps it while busy (it is not disabled). When it goes (the attempt
  // worked and Play takes its place) the focus moves to Play, so a keyboard player can press it.
  useEffect(() => {
    if (phase !== 'ready') return;
    const active = document.activeElement;
    if (!active || active === document.body) playButton.current?.focus();
  }, [phase]);

  // While the device check's own chunk loads, its failures stand in for the files'.
  const checking = phase === 'checking';
  const view = loadingView({
    phase,
    elapsedMs,
    online,
    failedRounds: checking ? chunkFailures : failedRounds,
    looked: checking ? chunkFailures > 0 : looked,
    retried,
  });
  const stuck = stuckRounds({
    phase,
    failedRounds: checking ? chunkFailures : failedRounds,
    retrying: busy,
  });
  useEffect(() => {
    onStuck(stuck);
    return () => onStuck(0);
  }, [onStuck, stuck]);
  // What a screen reader says: the words, or that Play is ready.
  const spoken = phase === 'ready' ? LOADING_WORDS.ready : view.words;
  return (
    <div className="asset-gate stage-background">
      {startLook.backdrop ? <LoadingBackdrop /> : null}
      {/* The page's heading; the icon says the rest. */}
      <h1 className="sr-only">Build a tank out of bubbles.</h1>
      <LoadingAnnouncer message={spoken} repeat={startFailures} />
      <div className="loading-foot">
        {phase === 'ready' ? (
          // Play takes the focus when a dialog closes over a button that is gone (the report
          // button, when loading ended under the open report).
          <button
            className="play-button"
            ref={playButton}
            onClick={play}
            {...{ [FOCUS_FALLBACK_ATTRIBUTE]: '' }}
          >
            Play <span aria-hidden="true">→</span>
          </button>
        ) : (
          <LoadingScreen
            view={view}
            fraction={loadingFraction(phase, filesFraction, artworkFraction)}
            busy={busy}
            onTryAgain={() => void tryAgain()}
            onReport={report}
          />
        )}
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <nav className="gate-legal" aria-label="Terms and privacy">
        <a href="/terms">Terms</a>
        <a href="/privacy">Privacy</a>
      </nav>
    </div>
  );
}
