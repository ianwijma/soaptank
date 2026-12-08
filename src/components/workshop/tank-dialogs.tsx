'use client';
import { useState } from 'react';
import { REPORT_REASONS, type ReportReason } from '@/game/core/workshop-tank';
import { PLAY_REPLACE } from '@/game/core/workshop-tank-page';
import { reportOutcomeText, reportTank, type ReportOutcome } from '@/game/services/workshop-report';
import { Dialog } from '../ui';

/** Report: one of four reasons, no text (decision 132). Says what happened in words. */
export function ReportDialog({
  tankId,
  version,
  tankName,
  onLoginEnded,
  onClose,
}: {
  tankId: string;
  version: number | null;
  tankName: string;
  /** The report met 401: the session is not (or no longer) there. */
  onLoginEnded?: () => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ReportOutcome | null>(null);
  const done = outcome?.status === 'sent';
  async function send() {
    if (!reason || busy) return;
    setBusy(true);
    const result = await reportTank(tankId, version, reason);
    setOutcome(result);
    setBusy(false);
    if (result.status === 'login') onLoginEnded?.();
  }
  return (
    <Dialog title="Report this tank" className="wk-dialog" onClose={onClose} busy={busy}>
      <p>
        Why should a moderator look at <b>{tankName}</b>?
      </p>
      <div className="wk-reasons" role="radiogroup" aria-label="Reason">
        {REPORT_REASONS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={reason === item.id}
            className="editor-chip"
            disabled={busy || done}
            onClick={() => setReason(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {outcome ? (
        <p role="status" data-testid="report-outcome" data-outcome={outcome.status}>
          {reportOutcomeText(outcome)}
        </p>
      ) : null}
      <div className="wk-dialog-actions">
        <button type="button" className="editor-pill" onClick={onClose}>
          {done ? 'Close' : 'Cancel'}
        </button>
        {done ? null : (
          <button
            type="button"
            className="editor-pill primary"
            disabled={!reason || busy}
            onClick={send}
          >
            Send report
          </button>
        )}
      </div>
    </Dialog>
  );
}

/** Unsubscribing asks first (decision 101: "after a short confirm"). */
export function UnsubscribeDialog({
  tankName,
  onConfirm,
  onClose,
}: {
  tankName: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title="Remove from your library?" className="wk-dialog" onClose={onClose}>
      <p>
        <b>{tankName}</b> leaves your library. You can subscribe again at any time.
      </p>
      <div className="wk-dialog-actions">
        <button type="button" className="editor-pill" onClick={onClose}>
          Keep it
        </button>
        <button type="button" className="editor-pill primary" onClick={onConfirm}>
          Unsubscribe
        </button>
      </div>
    </Dialog>
  );
}

/** "Play now" with a saved run: the new run replaces it, so the page asks first (as New game does). */
export function PlayNowDialog({
  tankName,
  onConfirm,
  onClose,
}: {
  tankName: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={PLAY_REPLACE.title} className="wk-dialog" onClose={onClose}>
      <p>{PLAY_REPLACE.body}</p>
      <p>
        You subscribe to <b>{tankName}</b> and start a new run.
      </p>
      <div className="wk-dialog-actions">
        <button type="button" className="editor-pill" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="editor-pill primary" onClick={onConfirm}>
          Play now
        </button>
      </div>
    </Dialog>
  );
}

/** Share: the tank's link, to copy (or to hand to the device's share window on a phone). */
export function ShareLinkDialog({
  link,
  tankName,
  onClose,
  kind = 'tank',
}: {
  link: string;
  /** What the link shows: a tank's name, or a publisher's handle. */
  tankName: string;
  onClose: () => void;
  kind?: 'tank' | 'publisher';
}) {
  const [status, setStatus] = useState('');
  return (
    <Dialog
      title={kind === 'tank' ? 'Share this tank' : 'Share this page'}
      className="wk-dialog"
      onClose={onClose}
    >
      <p>
        Anyone with this link sees {tankName}
        {kind === 'tank' ? ' in the workshop' : "'s tanks"}.
      </p>
      <input
        className="wk-link"
        aria-label={kind === 'tank' ? 'Tank link' : 'Page link'}
        readOnly
        value={link}
        onFocus={(event) => event.currentTarget.select()}
      />
      <p role="status">{status}</p>
      <div className="wk-dialog-actions">
        <button type="button" className="editor-pill" onClick={onClose}>
          Close
        </button>
        <button
          type="button"
          className="editor-pill primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setStatus('Link copied.');
            } catch {
              setStatus('Select the link and copy it.');
            }
          }}
        >
          Copy link
        </button>
      </div>
    </Dialog>
  );
}
