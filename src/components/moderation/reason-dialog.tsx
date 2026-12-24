'use client';
import { useId, useRef, useState } from 'react';
import {
  WRITTEN_REASON_MAX,
  cleanReason,
  writtenReasonProblem,
} from '@/game/core/moderation-queue';
import { Field, Pill } from '../kit/kit';
import { Dialog, DialogBody } from '../ui';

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
  danger = false,
  typeToConfirm,
  onConfirm,
  onCancel,
}: {
  title: string;
  /** An action that cannot be undone: the confirm button looks the part. */
  danger?: boolean;
  /** The word that must be typed before the action is done (an account's name, for an erasure). */
  typeToConfirm?: string;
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
  const [typed, setTyped] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const label = useId();
  const word = useId();

  async function confirm() {
    if (busy) return;
    const wrong =
      typeToConfirm !== undefined && typed.trim() !== typeToConfirm
        ? `Type “${typeToConfirm}” to confirm.`
        : writtenReasonProblem(text, optional);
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
        split
      >
        <DialogBody>
          <p className="mod-dialog-intro">{intro}</p>
          <label htmlFor={label}>
            <Field tall>
              <textarea
                id={label}
                ref={field}
                value={text}
                rows={4}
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
            </Field>
          </label>
          <p className="mod-dialog-count" aria-hidden="true">
            {cleanReason(text).length} / {WRITTEN_REASON_MAX}
          </p>
          {typeToConfirm !== undefined ? (
            <label className="mod-time" htmlFor={word}>
              <span className="mod-field-label">Type “{typeToConfirm}”</span>
              <Field>
                <input
                  id={word}
                  autoComplete="off"
                  spellCheck={false}
                  value={typed}
                  aria-label={`Type ${typeToConfirm} to confirm`}
                  disabled={busy}
                  onChange={(event) => {
                    setTyped(event.target.value);
                    setProblem(null);
                  }}
                />
              </Field>
            </label>
          ) : null}
          {problem ? (
            <p className="mod-problem" role="alert" data-testid="reason-problem">
              {problem}
            </p>
          ) : null}
        </DialogBody>
        <div className="dialog-actions mod-dialog-foot">
          <Pill disabled={busy} onClick={onCancel}>
            Cancel
          </Pill>
          <Pill
            tone={danger ? 'danger' : 'sun'}
            aria-disabled={busy || undefined}
            onClick={confirm}
          >
            {busy ? 'Working…' : confirmLabel}
          </Pill>
        </div>
      </Dialog>
    </div>
  );
}
