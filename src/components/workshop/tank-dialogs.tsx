'use client';
import { useState } from 'react';
import { REPORT_REASONS, type ReportReason } from '@/game/core/workshop-tank';
import { PLAY_REPLACE } from '@/game/core/workshop-tank-page';
import { reportOutcomeText, reportTank, type ReportOutcome } from '@/game/services/workshop-report';
import { Chip, Pill } from '../kit/kit';
import { Dialog, DialogBody } from '../ui';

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
    <Dialog title="Report this tank" className="wk-dialog" onClose={onClose} busy={busy} split>
      <DialogBody>
        <p>
          Why should a moderator look at <b>{tankName}</b>?
        </p>
        <div className="wk-reasons" role="radiogroup" aria-label="Reason">
          {REPORT_REASONS.map((item) => (
            <Chip
              key={item.id}
              role="radio"
              on={reason === item.id}
              disabled={busy || done}
              onClick={() => setReason(item.id)}
            >
              {item.label}
            </Chip>
          ))}
        </div>
        {outcome ? (
          <p role="status" data-testid="report-outcome" data-outcome={outcome.status}>
            {reportOutcomeText(outcome)}
          </p>
        ) : null}
      </DialogBody>
      <div className="dialog-actions wk-dialog-actions">
        <Pill onClick={onClose}>{done ? 'Close' : 'Cancel'}</Pill>
        {done ? null : (
          <Pill tone="sun" disabled={!reason || busy} onClick={send}>
            Send report
          </Pill>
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
    <Dialog title="Remove from your library?" className="wk-dialog" onClose={onClose} split>
      <DialogBody>
        <p>
          <b>{tankName}</b> leaves your library. You can subscribe again at any time.
        </p>
      </DialogBody>
      <div className="dialog-actions wk-dialog-actions">
        <Pill onClick={onClose}>Keep it</Pill>
        <Pill tone="sun" onClick={onConfirm}>
          Unsubscribe
        </Pill>
      </div>
    </Dialog>
  );
}

/** "Play now" with a saved run: the new run replaces it, so the page asks first (as New game does). */
export function PlayNowDialog({
  tankName,
  own = false,
  onConfirm,
  onClose,
}: {
  tankName: string;
  /** The player's own tank: nothing is subscribed (decision 187). */
  own?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={PLAY_REPLACE.title} className="wk-dialog" onClose={onClose} split>
      <DialogBody>
        <p>{PLAY_REPLACE.body}</p>
        <p>
          {own ? (
            <>
              You start a new run with your own <b>{tankName}</b>.
            </>
          ) : (
            <>
              You subscribe to <b>{tankName}</b> and start a new run.
            </>
          )}
        </p>
      </DialogBody>
      <div className="dialog-actions wk-dialog-actions">
        <Pill onClick={onClose}>Cancel</Pill>
        <Pill tone="sun" onClick={onConfirm}>
          Play now
        </Pill>
      </div>
    </Dialog>
  );
}
