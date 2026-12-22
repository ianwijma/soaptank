'use client';
import { useEffect, useState } from 'react';
import { LOADING_WORDS, type LoadingView } from '@/game/core/loading-state';

/** How long the region stays empty before it says its message again (ms). */
export const ANNOUNCE_GAP_MS = 120;

/**
 * What screen readers are told: one region that is always on the page (a region that mounts with
 * its text is often not heard) and that says `message` again whenever `repeat` changes, also when
 * the text is the same (a second failure of the same kind). It empties first, then fills.
 */
export function LoadingAnnouncer({ message, repeat }: { message: string; repeat: number }) {
  const [spoken, setSpoken] = useState('');
  useEffect(() => {
    setSpoken('');
    if (!message) return;
    const timer = setTimeout(() => setSpoken(message), ANNOUNCE_GAP_MS);
    return () => clearTimeout(timer);
  }, [message, repeat]);
  return (
    <p className="sr-only loading-announcer" role="status">
      {spoken}
    </p>
  );
}

/**
 * What the start screen shows while the game is not ready to play (decisions 277 to 279): the bar,
 * the words and the buttons of one `LoadingView` (`core/loading-state.ts`, the state table). It only
 * draws; `AssetGate` runs the loading and says what to draw. The look is the start screen's own for
 * now (step 2b gives it the reef and the icon).
 *
 * The bar is a real `<progress>` while it moves or waits, so a screen reader hears the amount. In
 * "cannot start" it is only decoration and is hidden from them. The "Report a problem" button
 * (`view.report`) is step 3's: the state allows it, but nothing is drawn for it yet.
 */
export function LoadingScreen({
  view,
  fraction,
  busy,
  onTryAgain,
}: {
  view: LoadingView;
  /** How far the bar is, 0 to 1. */
  fraction: number;
  /** "Try again" was pressed and the attempt runs: the button is busy. */
  busy: boolean;
  onTryAgain: () => void;
}) {
  const percent = Math.round(fraction * 100);
  return (
    <div
      className="asset-progress loading-screen"
      data-loading-state={view.state}
      data-dimmed={view.dimmed ? 'true' : undefined}
      data-warning={view.warning ? 'true' : undefined}
    >
      {view.warning ? null : (
        <div className="loading-bubble">
          {percent}
          <small>%</small>
        </div>
      )}
      {/* Spoken by the `LoadingAnnouncer` of the start screen, not by a region that mounts with its text. */}
      {view.words ? <p className="loading-words">{view.words}</p> : null}
      {view.warning ? (
        <progress max="1" value={fraction} aria-hidden="true" />
      ) : (
        <progress max="1" value={fraction} aria-label="Loading progress" />
      )}
      {view.tryAgain ? (
        <button
          type="button"
          className="try-again-button"
          // Not `disabled`: a disabled button that has the focus drops it, and a keyboard player
          // would start again from the top of the page. A press while busy does nothing.
          aria-disabled={busy}
          aria-busy={busy}
          onClick={busy ? undefined : onTryAgain}
        >
          {LOADING_WORDS.tryAgain}
        </button>
      ) : null}
    </div>
  );
}
