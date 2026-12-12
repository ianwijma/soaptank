'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTapAway } from '../use-tap-away';
import { publishedVersionLabel } from '@/game/core/published';
import { Icon } from '../ui';
import { EditorName, RoleChecks, type RoleBoxes, type SaveState } from './editor-save';

/** Why a button that is not wired yet does nothing. */
const SOON = 'Not available yet';

/** The items of the menu: its actions and its switch. */
const ITEMS = '[role="menuitem"], [role="menuitemcheckbox"]';

/** The save button as the top bar is told to show it. */
export interface SaveButton {
  state: SaveState;
  /** Why a `blocked` Save is refused (also the answer to a press). */
  reason: string;
  onSave: () => void;
}

/** The label of Save: "Saved" while the work equals what the library holds. */
const saveLabel = (save: SaveButton) => (save.state === 'saved' ? 'Saved' : 'Save');

/** The line under the name: the version label and whether the work is saved or kept as a draft. */
function NameSub({
  draft,
  saved,
  version,
  changed,
}: {
  draft: 'none' | 'saved' | 'unsaved';
  saved: boolean;
  /** The newest version the player published of this tank; none: never published. */
  version?: number | null;
  /** The work is no longer that version (parts or roles): the label says so. */
  changed?: boolean;
}) {
  return (
    <div className="editor-name-sub">
      <span className="editor-version">{publishedVersionLabel(version, changed)}</span>
      {saved ? (
        <span className="editor-draft">
          Saved<span className="editor-draft-more"> to library</span>
        </span>
      ) : null}
      {!saved && draft === 'saved' ? <span className="editor-draft">Draft saved</span> : null}
      {draft === 'unsaved' ? (
        <span className="editor-draft failed" role="status">
          Draft not saved on this device
        </span>
      ) : null}
    </div>
  );
}

/** The animation switch of the top right menu (decision 156). */
export interface AnimationSwitch {
  on: boolean;
  onToggle: () => void;
}

/**
 * The overflow menu (the three dots), top right. On the phone it holds the actions that have no
 * room in the bar (Publish is shown but off until its step; it sits here as on the desktop bar);
 * on the desktop (`save` absent) the bar has those, and the menu holds the animation switch alone.
 * The switch is a menu item that is checked or not and keeps the menu open: it is a setting.
 */
function OverflowMenu({
  save,
  run,
  animation,
  onEnterCode,
  onShare,
  onPublish,
  publishBlock,
  roles,
}: {
  /** Why Publish is withheld though the build has it (decision 210); its title, and what a press says. */
  publishBlock?: string;
  /** The two role switches of the Save step, in the menu on a phone (absent in a run). */
  roles?: RoleBoxes;
  /** Absent on the desktop: Save, Enter tank code, Share and Publish are in the bar there. */
  save?: SaveButton;
  /** In a run only Save is left in the menu. */
  run: boolean;
  animation: AnimationSwitch;
  onEnterCode?: () => void;
  onShare?: () => void;
  /** Absent: the build has no publishing, and the item is off. */
  onPublish?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useTapAway(holder, open, () => setOpen(false));
  function close(refocus: boolean) {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  }
  // Opening by pointer or key puts the focus on the first item that works.
  useEffect(() => {
    if (open) holder.current?.querySelector<HTMLElement>(`${ITEMS}:not(:disabled)`)?.focus();
  }, [open]);
  /**
   * The keys of the menu are the menu's: while it is open they do not reach the editor's own keys on
   * the window (Escape would clear the selection, the arrows would nudge it, Delete would delete it;
   * the animation switch keeps the menu open, so any of them can come while it has the focus).
   */
  function onKeyDown(event: KeyboardEvent) {
    if (open && event.key !== 'Tab') event.stopPropagation();
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    // Tab leaves the menu, which closes it as a menu does.
    if (event.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.stopPropagation();
    if (!open) {
      event.preventDefault();
      if (event.key === 'ArrowDown') setOpen(true);
      return;
    }
    const items = [
        ...(holder.current?.querySelectorAll<HTMLElement>(`${ITEMS}:not(:disabled)`) ?? []),
      ],
      at = items.indexOf(document.activeElement as HTMLElement);
    if (!items.length) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(at + step + items.length) % items.length].focus();
  }
  /** A role switch: a checked item that keeps the menu open, like the animation switch. */
  const roleItem = (label: string, on: boolean, last: boolean, toggle: () => void) => (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      aria-disabled={on && last ? true : undefined}
      className="editor-overflow-item"
      onClick={toggle}
    >
      <span className="editor-overflow-check" aria-hidden="true">
        {on ? '✓' : ''}
      </span>
      {label}
    </button>
  );
  const item = (
    label: string,
    icon: 'code' | 'share' | 'publish',
    run?: () => void,
    withheld?: string,
  ) => (
    <button
      type="button"
      role="menuitem"
      className="editor-overflow-item"
      disabled={!run}
      aria-disabled={withheld ? true : undefined}
      title={withheld ?? (run ? undefined : SOON)}
      onClick={() => {
        close(false);
        run?.();
      }}
    >
      <Icon name={icon} size={20} />
      {label}
    </button>
  );
  return (
    <div className="editor-overflow" ref={holder} onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        className="editor-orb"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
      {open ? (
        <div className="editor-overflow-menu" role="menu" aria-label="More">
          {save ? (
            <button
              type="button"
              role="menuitem"
              className="editor-overflow-item"
              disabled={save.state === 'saved'}
              aria-disabled={save.state === 'blocked' || undefined}
              title={save.state === 'blocked' ? save.reason : undefined}
              onClick={() => {
                // No dialog opens, so the focus goes back to the button that opened the menu.
                close(true);
                save.onSave();
              }}
            >
              {saveLabel(save)}
            </button>
          ) : null}
          {run || !save ? null : item('Enter tank code', 'code', onEnterCode)}
          {run || !save ? null : item('Share', 'share', onShare)}
          {run || !save ? null : item('Publish', 'publish', onPublish, publishBlock)}
          {run || !save || !roles ? null : (
            <>
              {roleItem('Usable as an enemy', roles.enemy, !roles.player, () =>
                roles.onChange({ enemy: !roles.enemy, player: roles.player }),
              )}
              {roleItem('Usable by the player', roles.player, !roles.enemy, () =>
                roles.onChange({ enemy: roles.enemy, player: !roles.player }),
              )}
            </>
          )}
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={animation.on}
            className="editor-overflow-item"
            onClick={animation.onToggle}
          >
            <span className="editor-overflow-check" aria-hidden="true">
              {animation.on ? '✓' : ''}
            </span>
            Animation
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The top bar. Back, the name (tap to rename), Save, Undo, Redo, Enter tank code, Share and Test
 * in arena and Play (quick play, row F7) work; Publish is shown but off until its step. On the
 * phone (`phone`) the bar is Back, the name, Test, Play and a menu: undo and redo sit on the canvas,
 * and Save, Enter tank code, Share and Publish are in the menu. In a run (`run`, decision 42) there
 * is no Enter tank code, Share, Publish, Test in arena or Play: the tank is for the run, not for a
 * code, the workshop, the arena or another run.
 */
export function EditorTopBar({
  name,
  backLabel,
  draft,
  saved,
  version,
  changed,
  save,
  canUndo,
  canRedo,
  phone = false,
  run = false,
  animation,
  onRename,
  onBack,
  onUndo,
  onRedo,
  onEnterCode,
  onShare,
  onTest,
  onPlay,
  onPublish,
  publishBlock,
  roles,
  banner,
}: {
  /** A line under the bar's buttons, the width of the bar (the banner of a remix). */
  banner?: ReactNode;
  /**
   * Why Publish is withheld though the game can publish (decision 210: a tank kept from a removed
   * workshop tank, with its build unchanged). The button looks off and says it as its title, and
   * stays pressable, so that the press can say it in the editor's notice, as a refused Save does.
   */
  publishBlock?: string;
  /** The role boxes of the Save step; absent in a run (the tank is the player's there). */
  roles?: RoleBoxes;
  name: string;
  /** Where Back goes: the screen the editor was opened from. */
  backLabel: string;
  /**
   * Whether a draft of the work is kept: not yet (`none`), on the device (`saved`), or only in
   * this session because the device refused it (`unsaved`).
   */
  draft: 'none' | 'saved' | 'unsaved';
  /** The work is what the library holds (it was saved and nothing changed since). */
  saved: boolean;
  /** The newest version published of this tank (the label under the name); absent: never. */
  version?: number | null;
  /** The work is no longer that version, by Share's test (parts or roles): "v3, changed". */
  changed?: boolean;
  save: SaveButton;
  canUndo: boolean;
  canRedo: boolean;
  /** The phone upright layout. */
  phone?: boolean;
  /** An edit during a run: no code, Share, Publish or arena test. */
  run?: boolean;
  /** The canvas animation, switched in the top right menu. */
  animation: AnimationSwitch;
  /** The tank got a new name (tap the name to edit it). */
  onRename: (name: string) => void;
  onBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
  /** Opens the window that reads a pasted tank code. */
  onEnterCode: () => void;
  /** Opens the share panel for the tank as it is now. */
  onShare: () => void;
  /** Tests the tank in the arena, or says what is missing. */
  onTest: () => void;
  /** Starts quick play with the tank as it is, or says what is missing. */
  onPlay: () => void;
  /** Opens Publish (saving first); absent where the game has no way to publish. */
  onPublish?: () => void;
}) {
  if (phone)
    return (
      <header className="editor-top editor-top-phone" aria-label="Editor tools">
        <button type="button" className="editor-orb" aria-label={backLabel} onClick={onBack}>
          <Icon name="back" size={22} />
        </button>
        <EditorName name={name} onRename={onRename}>
          <NameSub draft={draft} saved={saved} version={version} changed={changed} />
        </EditorName>
        {run ? null : (
          <>
            <button
              type="button"
              className="editor-orb primary"
              aria-label="Test in arena"
              onClick={onTest}
            >
              <Icon name="target" size={22} />
            </button>
            <button type="button" className="editor-orb" aria-label="Play" onClick={onPlay}>
              <Icon name="play" size={22} />
            </button>
          </>
        )}
        <OverflowMenu
          save={save}
          run={run}
          animation={animation}
          onEnterCode={onEnterCode}
          onShare={onShare}
          onPublish={onPublish}
          publishBlock={publishBlock}
          roles={roles}
        />
        {banner}
      </header>
    );
  return (
    <header className="editor-top" aria-label="Editor tools">
      <button type="button" className="editor-pill" onClick={onBack}>
        <Icon name="back" size={20} />
        {backLabel}
      </button>
      <EditorName
        name={name}
        onRename={onRename}
        action={
          <button
            type="button"
            className="editor-save"
            disabled={save.state === 'saved'}
            // A refused Save stays pressable: the press says why (a touch screen has no tooltip).
            aria-disabled={save.state === 'blocked' || undefined}
            title={save.state === 'blocked' ? save.reason : undefined}
            onClick={save.onSave}
          >
            {saveLabel(save)}
          </button>
        }
      >
        <NameSub draft={draft} saved={saved} version={version} changed={changed} />
        {roles && !run ? <RoleChecks roles={roles} /> : null}
      </EditorName>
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
      {run ? null : (
        <>
          <button type="button" className="editor-pill" onClick={onEnterCode}>
            <Icon name="code" size={20} />
            Enter tank code
          </button>
          <button type="button" className="editor-pill" onClick={onShare}>
            <Icon name="share" size={20} />
            Share
          </button>
          <button
            type="button"
            className="editor-pill"
            data-testid="editor-publish"
            disabled={!onPublish}
            aria-disabled={publishBlock ? true : undefined}
            title={publishBlock ?? (onPublish ? undefined : SOON)}
            onClick={onPublish}
          >
            <Icon name="publish" size={20} />
            Publish
          </button>
          <button type="button" className="editor-pill primary" onClick={onTest}>
            <Icon name="target" size={20} />
            Test in arena
          </button>
          <button type="button" className="editor-pill" onClick={onPlay}>
            <Icon name="play" size={20} />
            Play
          </button>
        </>
      )}
      <OverflowMenu run={run} animation={animation} />
      {banner}
    </header>
  );
}
