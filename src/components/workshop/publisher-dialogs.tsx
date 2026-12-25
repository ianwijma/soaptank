'use client';
import { useState } from 'react';
import {
  MAX_HANDLE,
  handleOutcomeText,
  handleProblem,
  type HandleOutcome,
} from '@/game/core/workshop-publisher';
import { changeHandle } from '@/game/services/workshop-account';
import { Field, Pill } from '../kit/kit';
import { Dialog, DialogBody } from '../ui';

/**
 * Changing the handle of the account (decision 121: any time, up to 32 characters, unique whatever
 * the case). The game checks only what it can see (empty, too long); the server decides the rest
 * and its words are shown as they come.
 */
export function ChangeHandleDialog({
  current,
  onChanged,
  onClose,
}: {
  current: string;
  onChanged: (handle: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(current);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<HandleOutcome | null>(null);
  const done = outcome?.status === 'changed';
  const problem = handleProblem(text);
  async function save() {
    if (problem || busy || done) return;
    setBusy(true);
    const result = await changeHandle(text.trim());
    setOutcome(result);
    setBusy(false);
    if (result.status === 'changed') onChanged(result.handle);
  }
  return (
    <Dialog title="Change your handle" className="wk-dialog" onClose={onClose} busy={busy} split>
      <DialogBody>
        <p>
          Your handle is the name on your tanks. Anyone can have it only once, and you can change it
          any time.
        </p>
        <Field className="wk-handle">
          <input
            aria-label="Handle"
            value={text}
            maxLength={MAX_HANDLE * 2}
            disabled={busy || done}
            autoComplete="off"
            onChange={(event) => {
              setText(event.target.value);
              setOutcome(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void save();
            }}
          />
        </Field>
        <p role="status" data-testid="handle-outcome" data-outcome={outcome?.status}>
          {outcome ? handleOutcomeText(outcome) : problem && text !== current ? problem : ''}
        </p>
      </DialogBody>
      <div className="dialog-actions wk-dialog-actions">
        <Pill onClick={onClose}>{done ? 'Close' : 'Cancel'}</Pill>
        {done ? null : (
          <Pill tone="sun" disabled={!!problem || busy || text.trim() === current} onClick={save}>
            Save handle
          </Pill>
        )}
      </div>
    </Dialog>
  );
}
