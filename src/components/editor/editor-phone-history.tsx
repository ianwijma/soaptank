'use client';
import { Pill } from '../kit/kit';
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
      <Pill data-round aria-label="Undo" disabled={!canUndo} onClick={onUndo}>
        <Icon name="undo" size={22} />
      </Pill>
      <Pill data-round aria-label="Redo" disabled={!canRedo} onClick={onRedo}>
        <Icon name="redo" size={22} />
      </Pill>
    </div>
  );
}
