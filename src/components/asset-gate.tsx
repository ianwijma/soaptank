'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AssetPack } from '@/game/assets/asset-pack';
import { loadingFraction, loadingView, type LoadingPhase } from '@/game/core/loading-state';
import { BubbleText } from './ui';
import { LoadingScreen } from './loading-screen';
import { photorealFiles, photorealRetryDelay } from '@/game/services/photoreal-files';
import { expirePreviewStorage } from '@/game/services/preview-expiry';
import { PROFILE_CHANGED, startOneProfile, type PlayChoice } from '@/game/services/profile-slots';
import { startFailureMark } from '@/game/services/start-failure';

/** "Try again" stays busy at least this long (ms), so a quick second failure is seen as a new try. */
const TRY_AGAIN_MIN_MS = 500;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The device check lives in the photoreal code; a chunk that does not load is asked for again. */
async function loadDeviceCheck() {
  for (let failed = 0; ; failed++) {
    try {
      return await import('@/game/render/photoreal/device-check');
    } catch {
      await sleep(photorealRetryDelay(failed));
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
}: {
  onReady: (pack: AssetPack, choice: PlayChoice) => string | null;
}) {
  const [phase, setPhase] = useState<LoadingPhase>('checking'),
    [retried, setRetried] = useState(false),
    [filesFraction, setFilesFraction] = useState(0),
    [artworkFraction, setArtworkFraction] = useState(0),
    [failedAttempts, setFailedAttempts] = useState(0),
    [online, setOnline] = useState(true),
    [elapsedMs, setElapsedMs] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pack = useRef<AssetPack | null>(null),
    running = useRef(false),
    startedAt = useRef(0);

  /** One opening attempt: device check, files, artwork. Never two at once. */
  const attempt = useCallback(async (retrying: boolean) => {
    if (running.current) return;
    running.current = true;
    startedAt.current = Date.now();
    setElapsedMs(0);
    // A press of Try again keeps the cannot-start screen (and its busy button) until it is decided.
    if (!retrying) setPhase('checking');
    try {
      const { checkDevice } = await loadDeviceCheck();
      let result = checkDevice();
      // A page that was hidden meanwhile is not a failed attempt: it runs again on return.
      while (!result.ok && document.visibilityState === 'hidden') {
        await whenVisible();
        result = checkDevice();
      }
      if (!result.ok) {
        // The files are not downloaded for a device that cannot start.
        setRetried(startFailureMark.recordFailure('device'));
        setPhase('cannot-start');
        return;
      }
      setPhase('files');
      await photorealFiles.start();
      setPhase('artwork');
      pack.current ??= await AssetPack.build((n) => setArtworkFraction(n));
      startFailureMark.recordSuccess('device');
      setPhase('ready');
    } catch {
      // The artwork could not be made: the same screen as a device that cannot start.
      setRetried(startFailureMark.recordFailure('device'));
      setPhase('cannot-start');
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    const show = () => {
      const progress = photorealFiles.progress;
      setFilesFraction(progress.totalBytes ? progress.loadedBytes / progress.totalBytes : 1);
      setFailedAttempts(progress.failedAttempts);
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

  const view = loadingView({ phase, elapsedMs, online, failedAttempts, retried });
  return (
    <div className="asset-gate stage-background">
      <div className="gate-bubbles" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="gate-wordmark">
        <BubbleText size={40}>soap tank</BubbleText>
      </div>
      <div className="asset-panel">
        <div className="eyebrow">ARENA SHOOTER</div>
        <h1>Build a tank out of bubbles.</h1>
        {phase === 'ready' ? (
          <button className="play-button" onClick={play}>
            Play <span aria-hidden="true">→</span>
          </button>
        ) : (
          <LoadingScreen
            view={view}
            fraction={loadingFraction(phase, filesFraction, artworkFraction)}
            busy={busy}
            onTryAgain={() => void tryAgain()}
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
