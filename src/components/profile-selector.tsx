'use client';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { PROFILE_FILE_MAX_CHARS } from '@/game/core/profile-file';
import { PROFILE_NAME_MAX } from '@/game/core/profile-validation';
import {
  canPlayWithoutSaving,
  fullNotice,
  keepSelection,
  preselectedSlot,
  rowViews,
  type RowView,
} from '@/game/core/profile-selector';
import { downloadSlot } from '@/game/services/profile-download';
import {
  deleteSlot,
  duplicateSlot,
  getLastUsedSlot,
  importIntoSlot,
  playSlot,
  PROFILE_CHANGED,
  readSlots,
  renameSlot,
  type PlayChoice,
  type SlotExpectation,
  type SlotReading,
} from '@/game/services/profile-slots';
import { Dialog } from './ui';

type Message = { kind: 'error' | 'info'; text: string };
/**
 * A question the player is answering. It remembers what it named when it opened, not the row as it
 * is now: a delete is only done to that profile (or that stored text), see `deleteSlot`.
 */
type Ask =
  | {
      kind: 'delete';
      slot: number;
      label: string;
      title: string;
      broken: boolean;
      expect: SlotExpectation;
    }
  | { kind: 'rename'; slot: number; label: string; title: string; expect: SlotExpectation }
  | null;

/** The six profile slots, their actions and Play. The list is read fresh each time it is shown. */
export function ProfileSelector({
  onPlay,
  autoFocus = false,
}: {
  /** The slot the player chose (carried to the shell, which loads exactly it) and whether it was stamped. */
  onPlay: (choice: PlayChoice) => void;
  autoFocus?: boolean;
}) {
  const [readings, setReadings] = useState<SlotReading[] | null>(null),
    [selected, setSelected] = useState<number | null>(null),
    [message, setMessage] = useState<Message | null>(null),
    [ask, setAsk] = useState<Ask>(null);
  const slots = useMemo(() => readings?.map((reading) => reading.info) ?? null, [readings]);
  const upload = useRef<HTMLInputElement>(null),
    uploadSlot = useRef(0),
    focusSlot = useRef<number | null>(null),
    list = useRef<HTMLUListElement>(null);
  const noticeId = useId();

  /** Reads the six slots again; `reselect` chooses the slot afresh instead of keeping the current one. */
  function refresh(reselect = false, startKeyboard = false) {
    const read = readSlots(),
      next = read.map((reading) => reading.info),
      lastUsed = getLastUsedSlot();
    const chosen = reselect
      ? preselectedSlot(next, lastUsed)
      : keepSelection(next, selected, lastUsed);
    setReadings(read);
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
        ? 'Choose a profile.'
        : slots
          ? fullNotice(slots)
          : null;

  function play() {
    if (!slots || (selected === null && !withoutSaving)) return;
    // Every slot is unavailable: the game plays on an in-memory profile, as it always could.
    if (selected === null) return onPlay({ slot: null, saved: false, expect: null });
    // A slot that loads always starts, even when the browser will not write the stamp; only a slot
    // that cannot be played at all (it turned broken or unreadable meanwhile) is refused here.
    // Play names the record the list showed; the slot may hold another one by now.
    const expect = expectOf(selected);
    const started = expect ? playSlot(selected, expect) : null;
    if (!started?.ok) {
      const reason = started ? started.reason : PROFILE_CHANGED;
      setMessage({ kind: 'error', text: reason });
      refresh();
      return;
    }
    onPlay(started.choice);
  }
  /** What the list shown right now says a slot holds (null: unknown, so nothing can be expected). */
  function expectOf(slot: number): SlotExpectation | null {
    return readings?.find((r) => r.info.slot === slot)?.expect ?? null;
  }
  function choose(row: RowView) {
    if (!row.selectable) return;
    setSelected(row.slot);
    setMessage(null);
  }
  /**
   * Arrow keys move to the next profile that can be played and select it, as the arrow keys of a
   * group of native radio buttons do (the previous one is no longer checked, so Play starts the
   * one in focus). Home and End go to the first and last. Profiles that cannot be played are skipped.
   */
  function moveFocus(event: KeyboardEvent<HTMLUListElement>) {
    const forward = ['ArrowDown', 'ArrowRight'],
      backward = ['ArrowUp', 'ArrowLeft'];
    if (![...forward, ...backward, 'Home', 'End'].includes(event.key)) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches('[data-slot]')) return;
    const playable = rows.filter((row) => row.selectable);
    if (!playable.length) return;
    const at = playable.findIndex((row) => row.slot === Number(target.dataset.slot));
    const step = forward.includes(event.key) ? 1 : -1;
    const to =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? playable.length - 1
          : // From a profile that cannot be played, forward starts at the first and back at the last.
            at === -1
            ? step === 1
              ? 0
              : playable.length - 1
            : (at + step + playable.length) % playable.length;
    event.preventDefault();
    const row = playable[to];
    choose(row);
    list.current?.querySelector<HTMLElement>(`[data-slot="${row.slot}"]`)?.focus();
  }
  /** Downloads the record named by `expect`; says so and reads the list again when it changed. */
  function download(row: RowView, expect: SlotExpectation | null) {
    const done = expect ? downloadSlot(row.slot, expect) : 'changed';
    if (done === 'ok') return;
    setMessage({
      kind: 'error',
      text:
        done === 'changed'
          ? 'That slot changed, so nothing was downloaded.'
          : `The browser would not download ${row.title}.`,
    });
    if (done === 'changed') refresh();
  }
  function duplicate(row: RowView) {
    const expect = expectOf(row.slot);
    const copy = expect
      ? duplicateSlot(row.slot, expect)
      : { ok: false as const, reason: 'That slot changed, so nothing was copied.' };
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

  // One tab stop for the group, as native radio buttons have: the checked one, else the first.
  const tabStop = selected ?? rows.find((row) => row.selectable)?.slot ?? null;
  return (
    <div className="profile-selector">
      {/* A labelled group of slots. Tab enters it once; arrow keys move and select; Enter and Space select. */}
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
                  aria-label={row.label}
                  aria-disabled={!row.selectable || undefined}
                  aria-describedby={detailId}
                  tabIndex={row.slot === tabStop ? 0 : -1}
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
                  <button className="slot-action" onClick={() => download(row, expectOf(row.slot))}>
                    Download
                  </button>
                ) : null}
                {actions.rename ? (
                  <button
                    className="slot-action"
                    onClick={() => {
                      // What the question names: this profile (its id).
                      const expect = expectOf(row.slot);
                      if (!expect) return;
                      setAsk({
                        kind: 'rename',
                        slot: row.slot,
                        label: row.label,
                        title: row.title,
                        expect,
                      });
                    }}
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
                    onClick={() => {
                      // What the question names: this profile (its id) or this stored text.
                      const expect = readings?.find((r) => r.info.slot === row.slot)?.expect;
                      if (!expect) return;
                      setAsk({
                        kind: 'delete',
                        slot: row.slot,
                        label: row.label,
                        title: row.title,
                        broken: row.mark !== null,
                        expect,
                      });
                    }}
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
      {ask?.kind === 'delete' ? (
        <DeleteDialog
          ask={ask}
          onDownload={() => {
            // The record the question names, not whatever is in the slot now.
            const row = rows.find((r) => r.slot === ask.slot);
            if (!row) return;
            const done = downloadSlot(ask.slot, ask.expect);
            if (done === 'ok') return;
            setMessage({
              kind: 'error',
              text:
                done === 'changed'
                  ? 'That slot changed, so nothing was downloaded.'
                  : `The browser would not download ${row.title}.`,
            });
            if (done === 'changed') {
              focusSlot.current = ask.slot;
              setAsk(null);
              refresh();
            }
          }}
          onClose={() => setAsk(null)}
          onDelete={() => {
            const removed = deleteSlot(ask.slot, ask.expect);
            setMessage(
              removed.ok
                ? { kind: 'info', text: `Deleted ${ask.label}.` }
                : removed.changed
                  ? { kind: 'error', text: removed.reason }
                  : { kind: 'error', text: `The browser would not delete ${ask.label}.` },
            );
            focusSlot.current = ask.slot;
            setAsk(null);
            // The list is read again either way: a slot that changed shows what is there now.
            refresh(removed.ok && ask.slot === selected);
          }}
        />
      ) : null}
      {ask?.kind === 'rename' ? (
        <RenameDialog
          ask={ask}
          onClose={() => setAsk(null)}
          onRename={(name) => {
            const result = renameSlot(ask.slot, name, ask.expect);
            if (!result.ok && result.changed) {
              // Another profile is in the slot now: nothing was renamed; show what is there.
              setMessage({ kind: 'error', text: result.reason });
              setAsk(null);
              refresh();
              return null;
            }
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
  ask,
  onDownload,
  onDelete,
  onClose,
}: {
  ask: Extract<NonNullable<Ask>, { kind: 'delete' }>;
  onDownload: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title={`Delete ${ask.label}?`} onClose={onClose} className="profile-dialog">
      <p>
        {ask.broken
          ? 'This profile cannot be loaded. Deleting it removes it from this browser.'
          : `“${ask.label}” will be removed from this browser.`}{' '}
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
  ask,
  onRename,
  onClose,
}: {
  ask: Extract<NonNullable<Ask>, { kind: 'rename' }>;
  onRename: (name: string) => string | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(ask.title),
    [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  return (
    <Dialog title={`Rename ${ask.label}`} onClose={onClose} className="profile-dialog">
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
