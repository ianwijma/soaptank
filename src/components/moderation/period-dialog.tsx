'use client';
import { useId, useState } from 'react';
import { periodOf } from '@/game/core/moderation-owner';
import { Dialog } from '../ui';

/** A time as a `datetime-local` field takes it ("2026-12-08T10:30"), in the owner's zone. */
function inputValue(at: number): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * The window that asks the owner for the two times of a period, to undo what one moderator did in
 * between (the owner's "undo"). It starts with the last day. Confirm stays pressable when the
 * period is wrong, so that the press can say why; `onConfirm` answers with a problem to show, or
 * null once it is done and the window should close.
 */
export function PeriodDialog({
  title,
  onConfirm,
  onCancel,
}: {
  title: string;
  onConfirm: (from: number, to: number) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [from, setFrom] = useState(() => inputValue(Date.now() - 24 * 3_600_000));
  const [to, setTo] = useState(() => inputValue(Date.now()));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fromId = useId();
  const toId = useId();

  async function confirm() {
    if (busy) return;
    const period = periodOf(from, to);
    if ('problem' in period) {
      setProblem(period.problem);
      return;
    }
    setBusy(true);
    setProblem(null);
    const refused = await onConfirm(period.from, period.to);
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
        <p className="mod-dialog-intro">
          What this moderator did between the two times is put back where it still stands: tanks
          they removed come back, reports they handled are open again, bans they gave are lifted.
          The log keeps its lines.
        </p>
        <label className="editor-search mod-reason mod-time" htmlFor={fromId}>
          <span className="mod-field-label">From</span>
          <input
            id={fromId}
            type="datetime-local"
            value={from}
            aria-label="From"
            disabled={busy}
            onChange={(event) => {
              setFrom(event.target.value);
              setProblem(null);
            }}
          />
        </label>
        <label className="editor-search mod-reason mod-time" htmlFor={toId}>
          <span className="mod-field-label">To</span>
          <input
            id={toId}
            type="datetime-local"
            value={to}
            aria-label="To"
            disabled={busy}
            onChange={(event) => {
              setTo(event.target.value);
              setProblem(null);
            }}
          />
        </label>
        {problem ? (
          <p className="mod-problem" role="alert" data-testid="period-problem">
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
            {busy ? 'Working…' : 'Undo this period'}
          </button>
        </div>
      </Dialog>
    </div>
  );
}
