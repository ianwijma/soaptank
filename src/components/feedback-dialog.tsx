'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildFeedbackDetails, type FeedbackDetailsInput } from '@/game/core/feedback-details';
import {
  addLeftOut,
  canSendFeedback,
  clipFeedback,
  FEEDBACK_CATEGORIES,
  feedbackCounter,
  feedbackSentItems,
  type FeedbackCategory,
} from '@/game/core/feedback-form';
import { browserFeedbackClient, type FeedbackClient } from '@/game/services/feedback-client';
import {
  filesSent,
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
}: {
  /** The game details as they are when the dialog opens. */
  details: FeedbackDetailsInput;
  /**
   * The picture, the save and the run, made when the dialog opened (level 2), and the ones left
   * out with why, which the game details list (decision 130).
   */
  files: Promise<FeedbackFileSet>;
  onClose: () => void;
  client?: FeedbackClient;
}) {
  const client = useMemo(() => given ?? browserFeedbackClient(), [given]);
  const report = useMemo(() => buildFeedbackDetails(details), [details]);
  // The files once made, and the picture's address for its preview. Until then, and for a file
  // that could not be made, the column lists nothing it does not send.
  const [attached, setAttached] = useState<{ files: FeedbackFiles; picture: string | null }>({
    files: {},
    picture: null,
  });
  useEffect(() => {
    let live = true;
    let picture: string | null = null;
    void files.then((ready) => {
      if (!live) return;
      picture = ready.files.screenshot ? URL.createObjectURL(ready.files.screenshot) : null;
      setAttached({ files: ready.files, picture });
    });
    return () => {
      live = false;
      if (picture) URL.revokeObjectURL(picture);
    };
  }, [files]);
  const items = useMemo(
    () => feedbackSentItems(report, filesSent(attached.files)),
    [report, attached.files],
  );
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<FeedbackCategory | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'form' });
  const siteKey = useRef<Promise<string | null> | null>(null);
  const widget = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  // Asked for once, on opening: no site key set means feedback cannot be sent (decision 118).
  useEffect(() => {
    let live = true;
    const asked = client.siteKey();
    siteKey.current = asked;
    void asked.then((key) => {
      if (live && key === null)
        setPhase((now) => (now.kind === 'form' ? { kind: 'unavailable' } : now));
    });
    return () => {
      live = false;
    };
  }, [client]);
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
    if (!canSendFeedback(message) || phase.kind === 'sending') return;
    setPhase({ kind: 'sending' });
    // The files are made by now in nearly every case; a send waits for them, never without them.
    const ready = await files;
    const key = await (siteKey.current ?? client.siteKey());
    if (key === null || !widget.current) return setPhase({ kind: 'unavailable' });
    const check = await client.token(key, widget.current);
    if ('failure' in check)
      return setPhase({ kind: check.failure === 'unavailable' ? 'unavailable' : 'error' });
    const outcome = await client.send({
      message: message.trim(),
      category,
      // The files left out and why, always listed, also when none is sent (decision 130).
      details: addLeftOut(report, ready.leftOut),
      token: check.token,
      files: ready.files,
    });
    setPhase(outcome.kind === 'sent' ? { kind: 'sent', issue: outcome.issue } : outcome);
  };

  const busy = phase.kind === 'sending';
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
        onClose={busy ? undefined : onClose}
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
                  {items.map((item) => (
                    <li key={item.id} className="feedback-item" data-feedback-item={item.id}>
                      <span className="feedback-tick" aria-hidden="true">
                        ✓
                      </span>
                      <span className="feedback-item-body">
                        <b>{item.title}</b>
                        {item.id === 'screenshot' && attached.picture ? (
                          // The picture that is sent, as it is sent: the larger preview of mockup B.
                          <img
                            className="feedback-picture"
                            src={attached.picture}
                            alt=""
                            data-testid="feedback-picture"
                          />
                        ) : null}
                        {item.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <p className="feedback-consent">
              {CONSENT}{' '}
              <a href="/privacy" target="_blank" rel="noopener">
                Privacy
              </a>
            </p>
            <div className="dialog-actions">
              <button type="button" className="text-button" disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="game-button primary"
                disabled={busy || !canSendFeedback(message)}
                aria-busy={busy || undefined}
                onClick={() => void send()}
              >
                SEND
              </button>
            </div>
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
            <div className="dialog-actions feedback-center">
              <button ref={primary} type="button" className="game-button primary" onClick={onClose}>
                CLOSE
              </button>
            </div>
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
            <div className="dialog-actions">
              {phase.kind === 'error' ? (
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
        )}
        {/* Cloudflare Turnstile's widget: invisible for most players, a check box when it asks. */}
        <div ref={widget} className="feedback-turnstile" />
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
