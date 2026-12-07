'use client';
import { useRef, useState, type ReactNode } from 'react';
import { EDITOR_NAME_MAX, acceptsEditorName, renamedTank } from '@/game/simulation/editor-save';

// The Save step of the editor. The two role checkboxes ("usable as an enemy", "usable by the
// player", decision 40) belong here too, but are built with workstream G's role rule (its own row),
// which adds them beside Save; nothing is built for them yet.

/** What the Save button is for now: usable, usable but refused with a reason, or nothing to save. */
export type SaveState = 'ready' | 'blocked' | 'saved';

/**
 * The tank's name at the top left (decision 41): tap it to edit it in place. Enter or leaving the
 * field takes the new name (trimmed; an empty one keeps the old), Escape gives the edit up. Only
 * the characters the old creator's name field took are accepted, up to 25.
 * `action` is what sits beside the name (the Save button) and `children` what is under it.
 */
export function EditorName({
  name,
  onRename,
  action,
  children,
}: {
  name: string;
  onRename: (name: string) => void;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(name);
  const cancelled = useRef(false);
  function finish() {
    setEditing(false);
    const next = renamedTank(text);
    if (!cancelled.current && next !== null && next !== name) onRename(next);
    cancelled.current = false;
  }
  return (
    <div className="editor-name">
      <div className="editor-name-line">
        <strong title={name}>
          {editing ? (
            <input
              className="editor-rename-input"
              type="text"
              aria-label="Tank name"
              value={text}
              maxLength={EDITOR_NAME_MAX}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => {
                if (acceptsEditorName(text, event.target.value)) setText(event.target.value);
              }}
              onBlur={finish}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur();
                else if (event.key === 'Escape') {
                  cancelled.current = true;
                  event.currentTarget.blur();
                }
              }}
            />
          ) : (
            <button
              type="button"
              className="editor-rename"
              aria-label={`Rename ${name}`}
              onClick={() => {
                setText(name);
                setEditing(true);
              }}
            >
              {name}
            </button>
          )}
        </strong>
        {action}
      </div>
      {children}
    </div>
  );
}
