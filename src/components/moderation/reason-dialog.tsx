'use client';
import { useId, useRef, useState } from 'react';
import {
  WRITTEN_REASON_MAX,
  cleanReason,
  writtenReasonProblem,
} from '@/game/core/moderation-queue';
import { Dialog } from '../ui';

/**
 * The window that asks a moderator for the written reason of a removal or a ban (decision 133: the
 * reason is required, in the moderator's own words, and goes in the log). Confirm stays pressable
 * when the reason is wrong, so that the press can say why (as the editor's Save does). `onConfirm`
 * answers with a problem to show, or null once the action is done and the window should close.
 */
export function ReasonDialog({
  title,
  intro,
  confirmLabel,
  optional = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  /** The reason may be left empty (lifting a ban, a report block); written, it is still checked. */
  optional?: boolean;
  /** One sentence on what will happen. */
  intro: string;
  confirmLabel: string;
  onConfirm: (reason: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const label = useId();

  async function confirm() {
    if (busy) return;
    const wrong = writtenReasonProblem(text, optional);
    if (wrong) {
      setProblem(wrong);
      field.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    const refused = await onConfirm(cleanReason(text));
    // Closed by the caller when it worked; the window is gone then, so nothing is set here.
    if (refused !== null) {
      setBusy(false);
      setProblem(refused);
    }
  }

  return (
    <div className="mod-window">
      <Dialog
        title={title}
        onClose={busy ? undefined : onCancel}
        className="mod-dialog"
        busy={busy}
      >
        <p className="mod-dialog-intro">{intro}</p>
        <label className="editor-search mod-reason" htmlFor={label}>
          <textarea
            id={label}
            ref={field}
            value={text}
            rows={4}
            maxLength={WRITTEN_REASON_MAX + 200}
            placeholder={
              optional
                ? 'A reason, if you want to give one. It goes in the log.'
                : 'The reason, in your own words. It goes in the log.'
            }
            aria-label="Reason"
            aria-invalid={problem !== null}
            disabled={busy}
            autoFocus
            onChange={(event) => {
              setText(event.target.value);
              setProblem(null);
            }}
          />
        </label>
        <p className="mod-dialog-count" aria-hidden="true">
          {cleanReason(text).length} / {WRITTEN_REASON_MAX}
        </p>
        {problem ? (
          <p className="mod-problem" role="alert" data-testid="reason-problem">
            {problem}
          </p>
        ) : null}
        <div className="mod-dialog-foot">
          <button type="button" className="editor-pill" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="editor-pill primary"
            aria-disabled={busy || undefined}
            onClick={confirm}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
