'use client';
import { Icon } from '../ui';

/** Why a button that is not wired yet does nothing. */
const SOON = 'Not available yet';

/**
 * The top bar. Back, Undo, Redo, Enter tank code, Share and Test in arena work; every other button
 * is shown but off until the step that wires it (save and rename, publish).
 */
export function EditorTopBar({
  name,
  backLabel,
  draft,
  canUndo,
  canRedo,
  onBack,
  onUndo,
  onRedo,
  onEnterCode,
  onShare,
  onTest,
}: {
  name: string;
  /** Where Back goes: the screen the editor was opened from. */
  backLabel: string;
  /**
   * Whether a draft of the work is kept: not yet (`none`), on the device (`saved`), or only in
   * this session because the device refused it (`unsaved`).
   */
  draft: 'none' | 'saved' | 'unsaved';
  canUndo: boolean;
  canRedo: boolean;
  onBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
  /** Opens the window that reads a pasted tank code. */
  onEnterCode: () => void;
  /** Opens the share panel for the tank as it is now. */
  onShare: () => void;
  /** Tests the tank in the arena, or says what is missing. */
  onTest: () => void;
}) {
  return (
    <header className="editor-top" aria-label="Editor tools">
      <button type="button" className="editor-pill" onClick={onBack}>
        <Icon name="back" size={20} />
        {backLabel}
      </button>
      <div className="editor-name">
        <div className="editor-name-line">
          <strong title={name}>{name}</strong>
          <button type="button" className="editor-save" disabled title={SOON}>
            Save
          </button>
        </div>
        <div className="editor-name-sub">
          <span className="editor-version">Not published</span>
          {draft === 'saved' ? <span className="editor-draft">Draft saved</span> : null}
          {draft === 'unsaved' ? (
            <span className="editor-draft failed" role="status">
              Draft not saved on this device
            </span>
          ) : null}
        </div>
      </div>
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
      <span className="editor-top-space" />
      <button type="button" className="editor-pill" onClick={onEnterCode}>
        <Icon name="code" size={20} />
        Enter tank code
      </button>
      <button type="button" className="editor-pill" onClick={onShare}>
        <Icon name="share" size={20} />
        Share
      </button>
      {/* Reserved: the workshop's Publish takes this place (workstream G). */}
      <button type="button" className="editor-pill" disabled title={SOON}>
        <Icon name="publish" size={20} />
        Publish
      </button>
      <button type="button" className="editor-pill primary" onClick={onTest}>
        <Icon name="play" size={20} />
        Test in arena
      </button>
    </header>
  );
}
