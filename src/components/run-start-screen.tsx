'use client';
import { useEffect, useRef, useState } from 'react';
import type { LoadingReportFacts } from '@/game/core/loading-report';
import { loadingView } from '@/game/core/loading-state';
import { photorealFiles } from '@/game/services/photoreal-files';
import { deviceRead, thrownStartError } from '@/game/services/start-failure';
import { LoadingAnnouncer, LoadingScreen } from './loading-screen';

/*
 * The loading screen over a run that is starting (`docs/photoreal-only-spec.md`, section 2): after a
 * second in its "Preparing" state over the menu's background, and as "cannot start" when the first
 * picture will not come. It only draws; `GameViewport` runs the start.
 */

/** A start that takes less than this shows nothing. */
export const RUN_LOADING_AFTER_MS = 1000;

export interface RunStart {
  /** Set once the start has failed: "cannot start". */
  failure?: {
    error: unknown;
    /** The attempt had failed before: the report is offered. */
    retried: boolean;
    /** Failures on this screen, so that each one is spoken. */
    count: number;
  };
  /** "Try again" was pressed and the attempt runs. */
  busy: boolean;
}

export function RunStartScreen({
  start: { failure, busy },
  progress,
  onTryAgain,
  onReport,
}: {
  start: RunStart;
  /** How far the start is, 0 to 1. */
  progress: () => number;
  onTryAgain: () => void;
  onReport?: (facts: LoadingReportFacts) => void;
}) {
  const [since] = useState(() => Date.now()),
    [elapsedMs, setElapsedMs] = useState(0),
    [fraction, setFraction] = useState(0),
    root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setInterval(() => {
      setElapsedMs(Date.now() - since);
      setFraction(progress());
    }, 200);
    return () => clearInterval(timer);
  }, [since, progress]);
  // The keyboard goes to Try again, unless the player is somewhere else (a dialog over the run).
  useEffect(() => {
    if (!failure) return;
    const active = document.activeElement;
    if (!active || active === document.body || active.classList.contains('game-canvas'))
      root.current?.querySelector<HTMLButtonElement>('.try-again-button')?.focus();
  }, [failure]);
  const view = loadingView({
    phase: failure ? 'cannot-start' : 'artwork',
    elapsedMs,
    online: true,
    failedRounds: 0,
    looked: false,
    retried: !!failure?.retried,
  });
  const shown = !!failure || elapsedMs >= RUN_LOADING_AFTER_MS;

  function report() {
    const files = photorealFiles.progress;
    onReport?.({
      state: view.state,
      loadedBytes: files.loadedBytes,
      totalBytes: files.totalBytes,
      filesDone: files.filesDone,
      fileCount: files.fileCount,
      failedFiles: photorealFiles.failingFiles(),
      failedRetries: failure?.retried ? Math.max(1, failure.count - 1) : 0,
      elapsedMs: Date.now() - since,
      online: navigator.onLine !== false,
      storage: photorealFiles.storage,
      startError: failure ? thrownStartError(failure.error, deviceRead.facts ?? undefined) : null,
      device: deviceRead.facts,
    });
  }

  return (
    <div className="run-start" ref={root}>
      <LoadingAnnouncer message={shown ? view.words : ''} repeat={failure?.count ?? 0} />
      {shown ? (
        <>
          <div className="loading-overlay" aria-hidden="true" />
          <div className="loading-foot">
            <LoadingScreen
              view={view}
              fraction={failure ? 1 : fraction}
              busy={busy}
              onTryAgain={onTryAgain}
              onReport={report}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}
