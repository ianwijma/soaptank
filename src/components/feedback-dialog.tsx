'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildFeedbackDetails, type FeedbackDetailsInput } from '@/game/core/feedback-details';
import {
  addLeftOut,
  canSendFeedback,
  clipFeedback,
  detailsJson,
  FEEDBACK_CATEGORIES,
  feedbackCounter,
  feedbackSentItems,
  type FeedbackCategory,
} from '@/game/core/feedback-form';
import {
  browserFeedbackClient,
  type FeedbackCheck,
  type FeedbackClient,
} from '@/game/services/feedback-client';
import {
  filesSent,
  settledFiles,
  type FeedbackFiles,
  type FeedbackFileSet,
} from '@/game/services/feedback-files';
import { Dialog, Icon } from './ui';
import './feedback.css';

/** Decision 89: used as is, with a link to the privacy page. */
const CONSENT =
  'Sends your message, a picture of the game, your save and details about the game and your device (browser, screen, settings) to a private GitHub repository, so the maintainer can fix things. GitHub stores it for us. We do not ask for your name or email. Do not write personal details in the message. After sending, you see a report number; quote it to ask us to delete your report.';

type Phase =
  | { kind: 'form' }
  | { kind: 'sending' }
  | { kind: 'sent'; issue: number }
  | { kind: 'error' }
  | { kind: 'unavailable' };

/**
 * The Feedback dialog (docs/feedback-plan.md, section 9, levels 1 and 2; mockup B, decision 106):
 * the message on the left, what is sent with it on the right, the picture of the game first.
 * Window-sized, so its text stays readable on a phone. Opened only from the menu and the pause
 * panel (decision 3); a run stays paused.
 */
export function FeedbackDialog({
  details,
  files,
  onClose,
  client: given,
  performance,
  prefill,
  showEverything = false,
  finish,
  onSent,
}: {
  /**
   * What is only known after the dialog opened (a crash report: the repair succeeded), added to the
   * details as shown and as sent. It may change while the dialog is open; nothing else moves.
   */
  finish?: (details: FeedbackDetailsInput) => FeedbackDetailsInput;
  onSent?: () => void;
  /** The game details as they are when the dialog opens. */
  details: FeedbackDetailsInput;
  /**
   * The picture, the save and the run, made when the dialog opened (level 2), and the ones left
   * out with why, which the game details list (decision 130).
   */
  files: Promise<FeedbackFileSet>;
  onClose: () => void;
  client?: FeedbackClient;
  /**
   * A performance recording from the preview developer tools: the dialog opens with category
   * Performance, the generated summary as the (editable) message, and the recording attached.
   */
  performance?: { message: string; file: Blob };
  /**
   * A report the game opens for the player (the loading screen's): the message it opens with, which
   * stays editable, and the category it is filed under. Nothing is sent before the player presses
   * Send.
   */
  prefill?: { message: string; category: FeedbackCategory | null };
  /** Offers "Show everything": the exact details text that goes with the report. */
  showEverything?: boolean;
}) {
  const client = useMemo(() => given ?? browserFeedbackClient(), [given]);
  const built = useMemo(() => buildFeedbackDetails(details), [details]);
  const report = useMemo(() => (finish ? finish(built) : built), [built, finish]);
  // A send waits for the files and the bot check: it takes the report as it is by then.
  const latest = useRef(report);
  useLayoutEffect(() => {
    latest.current = report;
  }, [report]);
  // The files once every one is decided (made, or left out), and the picture's address for its
  // preview; null while they are being prepared, and Send waits. What is shown here is exactly what
  // is sent: nothing that comes later is taken.
  const [attached, setAttached] = useState<{
    files: FeedbackFiles;
    picture: string | null;
    leftOut: FeedbackFileSet['leftOut'];
  } | null>(null);
  useEffect(() => {
    let live = true;
    let picture: string | null = null;
    setAttached(null);
    void settledFiles(files).then((ready) => {
      if (!live) return;
      picture = ready.files.screenshot ? URL.createObjectURL(ready.files.screenshot) : null;
      setAttached({ files: ready.files, picture, leftOut: ready.leftOut });
    });
    return () => {
      live = false;
      if (picture) URL.revokeObjectURL(picture);
    };
  }, [files]);
  const items = useMemo(
    () =>
      feedbackSentItems(
        report,
        { ...filesSent(attached?.files ?? {}), performance: !!performance },
        attached?.leftOut,
      ),
    [report, attached, performance],
  );
  // Said to a screen reader once the dialog is there (a live region must be there first).
  const [announce, setAnnounce] = useState('');
  const preparing = !attached;
  useEffect(() => {
    setAnnounce((now) =>
      preparing ? 'Preparing the picture and the save.' : now ? 'Ready to send.' : '',
    );
  }, [preparing]);
  // What the details say once the files are made: the text a send carries (the backend's own limit
  // applies to it, as to the send), shown as it is when the player asks for everything.
  const [everything, setEverything] = useState(false);
  const everythingText = useMemo(() => {
    if (!showEverything) return '';
    const sent = detailsJson(addLeftOut(report, attached?.leftOut ?? []));
    try {
      return JSON.stringify(JSON.parse(sent), null, 2);
    } catch {
      return sent;
    }
  }, [showEverything, report, attached]);
  const [message, setMessage] = useState(() =>
    clipFeedback(performance?.message ?? prefill?.message ?? ''),
  );
  const [category, setCategory] = useState<FeedbackCategory | null>(
    performance ? 'performance' : (prefill?.category ?? null),
  );
  const [phase, setPhase] = useState<Phase>({ kind: 'form' });
  // The bot check, started as soon as the site key is known; null when there is no key.
  const check = useRef<Promise<FeedbackCheck | null> | null>(null);
  // True while the player has to click the check box (it is visible, with its line of help).
  const [needsClick, setNeedsClick] = useState(false);
  const alive = useRef(true);
  const widget = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  // Asked for once, on opening: no site key set means feedback cannot be sent (decision 118). With
  // a key the bot check starts at once, on the form, so a click it asks for is seen there. It goes
  // when the dialog closes, never left behind.
  useEffect(() => {
    let live = true;
    alive.current = true;
    const started = client.siteKey().then((key) => {
      if (live && key === null)
        setPhase((now) => (now.kind === 'form' ? { kind: 'unavailable' } : now));
      if (!live || key === null || !widget.current) return null;
      return client.startCheck(key, widget.current, (needed) => {
        if (live) setNeedsClick(needed);
      });
    });
    check.current = started;
    return () => {
      live = false;
      alive.current = false;
      void started.then((started) => started?.remove());
    };
  }, [client]);
  // Unavailable and Sent have no Send: the check goes there, so it never shows a box or a note
  // (the Unavailable screen can be reached while the check still runs). Error keeps its check for
  // Try again.
  useEffect(() => {
    if (phase.kind !== 'unavailable' && phase.kind !== 'sent') return;
    setNeedsClick(false);
    void check.current?.then((running) => running?.remove());
  }, [phase.kind]);
  // Each end state (sent, error, unavailable) replaces the controls that held the focus: its
  // primary button takes it in the same commit, so keys never fall out of the dialog. The form
  // keeps the focus where the player put it; sending holds it in the dialog (`Dialog`'s busy focus).
  useLayoutEffect(() => {
    if (phase.kind === 'form' || phase.kind === 'sending') return;
    const button = primary.current;
    if (button && !button.disabled) button.focus({ preventScroll: true });
    else field.current?.focus({ preventScroll: true });
  }, [phase.kind]);

  const send = async () => {
    // Only the files that were shown.
    const ready = attached;
    if (!ready || !canSendFeedback(message) || phase.kind === 'sending') return;
    setPhase({ kind: 'sending' });
    // The check is already running; it gives its token, or waits for the player's click.
    const running = await check.current;
    if (!running) return alive.current ? setPhase({ kind: 'unavailable' }) : undefined;
    const answer = await running.token();
    if (!alive.current) return;
    if ('failure' in answer)
      return setPhase({ kind: answer.failure === 'unavailable' ? 'unavailable' : 'error' });
    const outcome = await client.send({
      message: message.trim(),
      category,
      // The files left out and why, always listed, also when none is sent (decision 130).
      details: addLeftOut(latest.current, ready.leftOut),
      token: answer.token,
      files: ready.files,
      performance: performance?.file,
    });
    if (!alive.current) return;
    if (outcome.kind === 'sent') onSent?.();
    setPhase(outcome.kind === 'sent' ? { kind: 'sent', issue: outcome.issue } : outcome);
  };

  const busy = phase.kind === 'sending';
  const onForm = phase.kind === 'form' || busy;
  const messageField = (rows: number) => (
    <>
      <textarea
        ref={field}
        id="feedback-message"
        className="tank-code feedback-message"
        rows={rows}
        value={message}
        placeholder="Tell us what happened, what you would like, or anything else."
        aria-describedby="feedback-count"
        readOnly={busy}
        onChange={(event) => setMessage(clipFeedback(event.target.value))}
      />
      <div id="feedback-count" className="feedback-count">
        {feedbackCounter(message)}
      </div>
    </>
  );

  return (
    <div className="vp-window feedback-window">
      <Dialog
        title="Feedback"
        // While the send waits for the player's click, they can still cancel.
        onClose={busy && !needsClick ? undefined : onClose}
        busy={busy}
        // The end states close with their own buttons, as decision 108 lists them.
        closeButton={phase.kind === 'form' || busy}
        className={`feedback-dialog${phase.kind === 'form' || busy ? ' feedback-wide' : ''}`}
      >
        {phase.kind === 'form' || phase.kind === 'sending' ? (
          <>
            <div className="feedback-panes">
              <div>
                <label className="feedback-pane-title" htmlFor="feedback-message">
                  Your message
                </label>
                {messageField(6)}
                <div className="feedback-chips" role="group" aria-label="Category (optional)">
                  {FEEDBACK_CATEGORIES.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className="feedback-chip"
                      aria-pressed={category === option.value}
                      disabled={busy}
                      onClick={() =>
                        setCategory((now) => (now === option.value ? null : option.value))
                      }
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="feedback-pane-title" id="feedback-sent-with">
                  Sent with your message
                </h3>
                <ul className="feedback-preview" aria-labelledby="feedback-sent-with">
                  {preparing ? (
                    <li className="feedback-item" data-feedback-item="preparing">
                      <span className="feedback-tick off" aria-hidden="true">
                        …
                      </span>
                      <span className="feedback-item-body">
                        <b>Picture and save</b>
                        Preparing
                      </span>
                    </li>
                  ) : null}
                  {items.map((item) => (
                    <li key={item.id} className="feedback-item" data-feedback-item={item.id}>
                      <span
                        className={`feedback-tick${item.notIncluded ? ' off' : ''}`}
                        aria-hidden="true"
                      >
                        {item.notIncluded ? '–' : '✓'}
                      </span>
                      <span className="feedback-item-body">
                        <b>{item.title}</b>
                        {item.id === 'screenshot' && attached?.picture ? (
                          // The picture that is sent, as it is sent: the larger preview of mockup B.
                          <img
                            className="feedback-picture"
                            src={attached.picture}
                            alt=""
                            data-testid="feedback-picture"
                          />
                        ) : null}
                        {item.text}
                        {item.note ? <span className="feedback-note">{item.note}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="sr-only" id="feedback-files-status" role="status">
                  {announce}
                </p>
                {showEverything ? (
                  <div className="feedback-everything">
                    <button
                      type="button"
                      className="text-button feedback-everything-toggle"
                      aria-expanded={everything}
                      aria-controls="feedback-everything-text"
                      onClick={() => setEverything((now) => !now)}
                    >
                      {everything ? 'Hide everything' : 'Show everything'}
                    </button>
                    {everything ? (
                      <pre
                        id="feedback-everything-text"
                        className="feedback-everything-text"
                        data-testid="feedback-everything"
                        // The text is long and can be scrolled; a keyboard player can reach it.
                        tabIndex={0}
                        aria-label="Everything that is sent with your message"
                      >
                        {everythingText}
                      </pre>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
            <p className="feedback-consent">
              {CONSENT}{' '}
              <a href="/privacy" target="_blank" rel="noopener">
                Privacy
              </a>
            </p>
          </>
        ) : phase.kind === 'sent' ? (
          <div className="feedback-end" role="status">
            <div className="feedback-status ok" aria-hidden="true">
              ✓
            </div>
            <p className="feedback-lead">Thank you. Your report was sent.</p>
            <p className="feedback-report-number" data-testid="feedback-report-number">
              Report #{phase.issue}
            </p>
            <p>Quote this number to ask us to delete your report.</p>
          </div>
        ) : (
          <div className="feedback-end">
            <div className="feedback-status err" aria-hidden="true">
              !
            </div>
            <div role="alert">
              {phase.kind === 'error' ? (
                <>
                  <p className="feedback-lead feedback-warn">Your report was not sent.</p>
                  <p>Something went wrong. Your message is still here. You can try again.</p>
                </>
              ) : (
                <>
                  <p className="feedback-lead feedback-warn">Feedback cannot be sent right now.</p>
                  <p>
                    The game cannot reach the feedback service. You can copy your message and send
                    it later.
                  </p>
                </>
              )}
            </div>
            <label className="sr-only" htmlFor="feedback-message">
              Your message
            </label>
            {messageField(3)}
          </div>
        )}
        {/* Cloudflare Turnstile's check, started when the dialog opened. It stays in this one place
            for every state, above the buttons: invisible for most players, a check box (with a line
            of help) when it asks for a click. */}
        {/* The footer: the check and the buttons. On the form it sticks to the bottom of the dialog's
            scroll area, so it shows without scrolling. */}
        <div className="feedback-foot" data-sticky={onForm || undefined}>
          <div className="feedback-check" data-needed={needsClick || undefined}>
            {/* The region stays mounted, only its text comes and goes, so it is announced. */}
            <p className="feedback-check-note" role="status">
              {needsClick ? 'Confirm you are not a robot to send.' : ''}
            </p>
            {/* Never display:none: a hidden iframe may be throttled and the invisible check stall. */}
            <div ref={widget} className="feedback-turnstile" />
          </div>
          <div className={`dialog-actions${phase.kind === 'sent' ? ' feedback-center' : ''}`}>
            {onForm ? (
              <>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy && !needsClick}
                  onClick={onClose}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="game-button primary feedback-send"
                  disabled={busy || preparing || !canSendFeedback(message)}
                  aria-describedby={preparing ? 'feedback-files-status' : undefined}
                  aria-busy={busy || undefined}
                  aria-label={busy ? 'Sending' : undefined}
                  data-busy={busy || undefined}
                  onClick={() => void send()}
                >
                  <span className="feedback-send-label">SEND</span>
                  {busy ? <span className="feedback-spinner" aria-hidden="true" /> : null}
                </button>
              </>
            ) : phase.kind === 'sent' ? (
              <button ref={primary} type="button" className="game-button primary" onClick={onClose}>
                CLOSE
              </button>
            ) : phase.kind === 'error' ? (
              <>
                <button type="button" className="text-button" onClick={onClose}>
                  Cancel
                </button>
                <button
                  ref={primary}
                  type="button"
                  className="game-button primary"
                  disabled={!canSendFeedback(message)}
                  onClick={() => void send()}
                >
                  TRY AGAIN
                </button>
              </>
            ) : (
              <>
                <button type="button" className="text-button" onClick={onClose}>
                  Close
                </button>
                <button
                  ref={primary}
                  type="button"
                  className="game-button primary"
                  onClick={() => void client.copy(message)}
                >
                  COPY TEXT
                </button>
              </>
            )}
          </div>
        </div>
      </Dialog>
    </div>
  );
}

/** The menu's Feedback button: a pill in the window's bottom left corner. */
export function FeedbackPill({
  onOpen,
  covered = false,
}: {
  onOpen: () => void;
  covered?: boolean;
}) {
  return (
    <button
      type="button"
      className="editor-pill feedback-pill"
      data-covered={covered || undefined}
      aria-hidden={covered || undefined}
      tabIndex={covered ? -1 : undefined}
      onClick={onOpen}
    >
      <Icon name="feedback" size={16} />
      Feedback
    </button>
  );
}
