'use client';
import { Icon } from '../ui';

/**
 * Undo and redo on the phone: two round buttons down the left edge of the canvas (the top bar has
 * no room for them). They are the same two actions as the desktop top bar's.
 */
export function EditorPhoneHistory({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}) {
  return (
    <div className="editor-phone-history" role="group" aria-label="History">
      <button
        type="button"
        className="editor-orb"
        aria-label="Undo"
        disabled={!canUndo}
        onClick={onUndo}
      >
        <Icon name="undo" size={22} />
      </button>
      <button
        type="button"
        className="editor-orb"
        aria-label="Redo"
        disabled={!canRedo}
        onClick={onRedo}
      >
        <Icon name="redo" size={22} />
      </button>
    </div>
  );
}
