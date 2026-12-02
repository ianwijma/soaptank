'use client';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { PROFILE_FILE_MAX_CHARS } from '@/game/core/profile-file';
import { PROFILE_NAME_MAX } from '@/game/core/profile-validation';
import {
  canPlayWithoutSaving,
  fullNotice,
  keepSelection,
  preselectedSlot,
  rowViews,
  type RowView,
  type SlotState,
} from '@/game/core/profile-selector';
import { downloadSlot } from '@/game/services/profile-download';
import {
  deleteSlot,
  duplicateSlot,
  getLastUsedSlot,
  importIntoSlot,
  listSlots,
  renameSlot,
  selectSlot,
} from '@/game/services/profile-slots';
import { Dialog } from './ui';

type Message = { kind: 'error' | 'info'; text: string };
type Ask = { kind: 'delete' | 'rename'; slot: number } | null;

/** The six profile slots, their actions and Play. The list is read fresh each time it is shown. */
export function ProfileSelector({
  onPlay,
  autoFocus = false,
}: {
  onPlay: () => void;
  autoFocus?: boolean;
}) {
  const [slots, setSlots] = useState<SlotState[] | null>(null),
    [selected, setSelected] = useState<number | null>(null),
    [message, setMessage] = useState<Message | null>(null),
    [ask, setAsk] = useState<Ask>(null);
  const upload = useRef<HTMLInputElement>(null),
    uploadSlot = useRef(0),
    focusSlot = useRef<number | null>(null),
    list = useRef<HTMLUListElement>(null);
  const noticeId = useId();

  /** Reads the six slots again; `reselect` chooses the slot afresh instead of keeping the current one. */
  function refresh(reselect = false, startKeyboard = false) {
    const next = listSlots(),
      lastUsed = getLastUsedSlot();
    const chosen = reselect
      ? preselectedSlot(next, lastUsed)
      : keepSelection(next, selected, lastUsed);
    setSlots(next);
    setSelected(chosen);
    // Coming back from the menu, the keyboard starts on the chosen slot (the button that was
    // pressed is gone).
    if (startKeyboard) focusSlot.current = chosen ?? 1;
  }
  useEffect(() => {
    // A control that went away (a deleted profile's Delete button) hands focus to its slot.
    const slot = focusSlot.current;
    focusSlot.current = null;
    if (slot !== null) list.current?.querySelector<HTMLElement>(`[data-slot="${slot}"]`)?.focus();
  });
  useEffect(() => refresh(true, autoFocus), []);

  const offset = -new Date().getTimezoneOffset();
  const rows = slots ? rowViews(slots, offset) : [];
  const withoutSaving = slots ? canPlayWithoutSaving(slots) : false;
  const notice =
    slots && withoutSaving
      ? 'The browser would not let any profile be read, so nothing can be saved.'
      : slots && selected === null
        ? 'Choose a profile to play.'
        : slots
          ? fullNotice(slots)
          : null;

  function play() {
    if (!slots || (selected === null && !withoutSaving)) return;
    if (selected !== null) {
      const picked = selectSlot(selected);
      if (!picked.ok) {
        setMessage({ kind: 'error', text: picked.reason });
        refresh();
        return;
      }
    }
    onPlay();
  }
  function choose(row: RowView) {
    if (!row.selectable) return;
    setSelected(row.slot);
    setMessage(null);
  }
  function moveFocus(event: KeyboardEvent<HTMLUListElement>) {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches('[data-slot]')) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-slot]'));
    const at = buttons.indexOf(target);
    const to =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : Math.min(buttons.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)));
    event.preventDefault();
    buttons[to]?.focus();
  }
  function download(row: RowView) {
    if (!downloadSlot(row.slot))
      setMessage({ kind: 'error', text: `The browser would not download ${row.title}.` });
  }
  function duplicate(row: RowView) {
    const copy = duplicateSlot(row.slot);
    setMessage(
      copy.ok
        ? { kind: 'info', text: `Copied into slot ${copy.slot}.` }
        : { kind: 'error', text: copy.reason },
    );
    refresh();
  }
  async function readUpload(file: File | undefined) {
    const slot = uploadSlot.current;
    if (!file) return;
    let text = '';
    try {
      if (file.size > PROFILE_FILE_MAX_CHARS)
        throw new Error('This file is too big to be a profile.');
      text = await file.text();
    } catch (error) {
      setMessage({
        kind: 'error',
        text: error instanceof Error ? error.message : 'The file could not be read.',
      });
      return;
    }
    const result = importIntoSlot(slot, text);
    setMessage(
      result.ok
        ? { kind: 'info', text: `Loaded the file into slot ${slot}.` }
        : { kind: 'error', text: result.reason },
    );
    refresh();
  }

  const asked = ask ? rows.find((row) => row.slot === ask.slot) : undefined;
  return (
    <div className="profile-selector">
      {/* A labelled group of slots. Arrow keys and Tab move between them; Enter and Space select. */}
      <ul
        className="slot-list"
        role="radiogroup"
        aria-label="Profiles"
        ref={list}
        onKeyDown={moveFocus}
      >
        {rows.map((row) => {
          const isSelected = row.slot === selected,
            detailId = `${noticeId}-slot-${row.slot}`,
            { actions } = row;
          return (
            <li
              key={row.slot}
              role="none"
              className={`slot-row${isSelected ? ' selected' : ''}${row.selectable ? '' : ' unplayable'}`}
            >
              <span className="slot-dot" aria-hidden="true" />
              <div className="slot-text">
                <button
                  className="slot-select"
                  role="radio"
                  data-slot={row.slot}
                  aria-checked={isSelected}
                  aria-disabled={!row.selectable || undefined}
                  aria-describedby={detailId}
                  onClick={() => choose(row)}
                >
                  {row.title}
                </button>
                <span id={detailId} className="slot-detail">
                  {row.mark ? <b className="slot-mark">{row.mark}</b> : null}
                  {row.detail}
                </span>
              </div>
              <div className="slot-actions" role="group" aria-label={row.label}>
                {actions.upload ? (
                  <button
                    className="slot-action"
                    onClick={() => {
                      uploadSlot.current = row.slot;
                      upload.current?.click();
                    }}
                  >
                    Upload
                  </button>
                ) : null}
                {actions.download ? (
                  <button className="slot-action" onClick={() => download(row)}>
                    Download
                  </button>
                ) : null}
                {actions.rename ? (
                  <button
                    className="slot-action"
                    onClick={() => setAsk({ kind: 'rename', slot: row.slot })}
                  >
                    Rename
                  </button>
                ) : null}
                {actions.duplicate ? (
                  <button
                    className="slot-action"
                    aria-disabled={!actions.duplicate.enabled || undefined}
                    aria-describedby={actions.duplicate.enabled ? undefined : noticeId}
                    onClick={() => actions.duplicate?.enabled && duplicate(row)}
                  >
                    Duplicate
                  </button>
                ) : null}
                {actions.delete ? (
                  <button
                    className="slot-action"
                    onClick={() => setAsk({ kind: 'delete', slot: row.slot })}
                  >
                    Delete
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <input
        ref={upload}
        type="file"
        accept=".soapprofile"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const input = event.currentTarget;
          void readUpload(input.files?.[0]).finally(() => (input.value = ''));
        }}
      />
      <p
        className={`slot-notice${notice || message?.kind === 'info' ? ' shown' : ''}`}
        role="status"
      >
        {message?.kind === 'info' ? `${message.text} ` : null}
        <span id={noticeId}>{notice}</span>
      </p>
      {message?.kind === 'error' ? (
        <p className="form-error" role="alert">
          {message.text}
        </p>
      ) : null}
      <button
        className="play-button"
        disabled={!slots || (selected === null && !withoutSaving)}
        onClick={play}
      >
        Play <span aria-hidden="true">→</span>
      </button>
      {ask?.kind === 'delete' && asked ? (
        <DeleteDialog
          row={asked}
          onDownload={() => download(asked)}
          onClose={() => setAsk(null)}
          onDelete={() => {
            const removed = deleteSlot(asked.slot);
            setMessage(
              removed
                ? { kind: 'info', text: `Deleted ${asked.title}.` }
                : { kind: 'error', text: `The browser would not delete ${asked.title}.` },
            );
            focusSlot.current = asked.slot;
            setAsk(null);
            refresh(asked.slot === selected);
          }}
        />
      ) : null}
      {ask?.kind === 'rename' && asked ? (
        <RenameDialog
          row={asked}
          onClose={() => setAsk(null)}
          onRename={(name) => {
            const result = renameSlot(asked.slot, name);
            if (!result.ok) return result.reason;
            setMessage(null);
            setAsk(null);
            refresh();
            return null;
          }}
        />
      ) : null}
    </div>
  );
}

function DeleteDialog({
  row,
  onDownload,
  onDelete,
  onClose,
}: {
  row: RowView;
  onDownload: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={`Delete ${row.label}?`} onClose={onClose} className="profile-dialog">
      <p>
        {row.mark
          ? 'This profile cannot be loaded. Deleting it removes it from this browser.'
          : `“${row.title}” will be removed from this browser.`}{' '}
        This cannot be undone.
      </p>
      <p>Download a copy first if you may want it back.</p>
      <div className="dialog-actions">
        <button className="game-button" onClick={onDownload}>
          DOWNLOAD
        </button>
        <button className="game-button" onClick={onClose}>
          CANCEL
        </button>
        <button className="game-button primary" onClick={onDelete}>
          DELETE
        </button>
      </div>
    </Dialog>
  );
}

function RenameDialog({
  row,
  onRename,
  onClose,
}: {
  row: RowView;
  onRename: (name: string) => string | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(row.title),
    [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  return (
    <Dialog title={`Rename ${row.label}`} onClose={onClose} className="profile-dialog">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setError(onRename(name) ?? '');
        }}
      >
        <label className="profile-name-field">
          Profile name
          <input
            ref={input}
            value={name}
            maxLength={PROFILE_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="dialog-actions">
          <button type="button" className="game-button" onClick={onClose}>
            CANCEL
          </button>
          <button type="submit" className="game-button primary">
            SAVE
          </button>
        </div>
      </form>
    </Dialog>
  );
}
