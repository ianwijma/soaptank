'use client';
import { useEffect, useRef, useState } from 'react';
import { LOADING_WORDS, type LoadingView } from '@/game/core/loading-state';
import { LOADING_ICON, LOADING_REEF_UPRIGHT, LOADING_REEF_WIDE } from './loading-pictures';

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
 * What is behind the loading screen's words (decision 278): the photoreal reef with the dark
 * overlay, and the app icon in front. All of it is plain HTML and CSS, so it is in the first paint
 * and needs no JavaScript: the small reef (a data address in `loading-reef.css`) is shown at once,
 * stretched and blurred, and the sharp reef (one file for a tall window, one for a wide one) fades
 * in over it when it has loaded (at once with reduced motion). If it never loads, the small one
 * stays. The brightness, blur and overlay are in `globals.css`.
 */
export function LoadingBackdrop() {
  const [sharp, setSharp] = useState(false);
  const reef = useRef<HTMLImageElement>(null);
  // The picture may have loaded before the page woke up: its load event is then already gone.
  useEffect(() => {
    if (reef.current?.complete && reef.current.naturalWidth > 0) setSharp(true);
  }, []);
  return (
    <div className="loading-backdrop" aria-hidden="true">
      <div className="loading-reef">
        <div className="loading-reef-small" />
        <picture>
          <source media="(min-aspect-ratio: 1/1)" srcSet={LOADING_REEF_WIDE} />
          <img
            ref={reef}
            className="loading-reef-sharp"
            data-ready={sharp ? 'true' : undefined}
            src={LOADING_REEF_UPRIGHT}
            alt=""
            decoding="async"
            onLoad={() => setSharp(true)}
          />
        </picture>
      </div>
      <div className="loading-overlay" />
      <img
        className="loading-icon"
        src={LOADING_ICON}
        alt=""
        width={768}
        height={768}
        fetchPriority="high"
        decoding="async"
      />
    </div>
  );
}

/**
 * What the start screen shows while the game is not ready to play (decisions 277 to 279): the words,
 * the button and the bar of one `LoadingView` (`core/loading-state.ts`, the state table), at the
 * bottom of the screen over `LoadingBackdrop`. It only draws; `AssetGate` runs the loading and says
 * what to draw.
 *
 * The bar is a real `<progress>` while it moves or waits, so a screen reader hears the amount. In
 * "cannot start" it is only decoration and is hidden from them. The outlined "Report a problem"
 * button shows when the state allows it (`view.report`); it opens the report form, and nothing is
 * sent until the player presses Send there.
 */
export function LoadingScreen({
  view,
  fraction,
  busy,
  onTryAgain,
  onReport,
}: {
  view: LoadingView;
  /** How far the bar is, 0 to 1. */
  fraction: number;
  /** "Try again" was pressed and the attempt runs: the button is busy. */
  busy: boolean;
  onTryAgain: () => void;
  /** "Report a problem" was pressed. */
  onReport: () => void;
}) {
  return (
    <div
      className="loading-screen"
      data-loading-state={view.state}
      data-dimmed={view.dimmed ? 'true' : undefined}
      data-warning={view.warning ? 'true' : undefined}
    >
      {/* Spoken by the `LoadingAnnouncer` of the start screen, not by a region that mounts with its text. */}
      {view.words ? <p className="loading-words">{view.words}</p> : null}
      {view.tryAgain || view.report ? (
        <div className="loading-buttons">
          {view.tryAgain ? (
            <button
              type="button"
              className="try-again-button"
              // Not `disabled`: a disabled button that has the focus drops it, and a keyboard
              // player would start again from the top of the page. A press while busy does nothing.
              aria-disabled={busy}
              aria-busy={busy}
              onClick={busy ? undefined : onTryAgain}
            >
              {LOADING_WORDS.tryAgain}
            </button>
          ) : null}
          {view.report ? (
            <button type="button" className="report-button" onClick={onReport}>
              {LOADING_WORDS.report}
            </button>
          ) : null}
        </div>
      ) : null}
      {view.warning ? (
        <progress max="1" value={fraction} aria-hidden="true" />
      ) : (
        <progress max="1" value={fraction} aria-label="Loading progress" />
      )}
    </div>
  );
}
