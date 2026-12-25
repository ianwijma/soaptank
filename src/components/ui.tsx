'use client';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { canonicalHotkey, mouseCode } from '@/game/core/hotkeys';
import { FOCUS_FALLBACK_ATTRIBUTE, focusAfterDialog } from './focus-return';
import { Panel, Pill } from './kit/kit';
export function BubbleText({
  children,
  size = 24,
  color = '#fff',
  className = '',
}: {
  children: string;
  size?: number;
  color?: string;
  className?: string;
}) {
  return (
    <span className={`bubble-text bubble-lettering ${className}`} style={{ fontSize: size, color }}>
      {children}
    </span>
  );
}
export function Icon({
  name,
  size = 24,
}: {
  name:
    | 'play'
    | 'plus'
    | 'settings'
    | 'library'
    | 'back'
    | 'info'
    | 'pause'
    | 'close'
    | 'trash'
    | 'quit'
    | 'undo'
    | 'redo'
    | 'code'
    | 'share'
    | 'publish'
    | 'profile'
    | 'target'
    | 'workshop'
    | 'remix'
    | 'lock'
    | 'sliders'
    | 'feedback';
  size?: number | string;
}) {
  const paths = {
    play: <path d="M8 4 21 12 8 20Z" fill="currentColor" stroke="none" />,
    quit: (
      <>
        <path d="M14 5 5 12 14 19Z" fill="currentColor" stroke="none" />
        <path d="M18 5v14" />
      </>
    ),
    plus: <path d="M12 4v16M4 12h16" />,
    settings: (
      <>
        <path d="m9 3-1 3-3 1 1 3-2 2 2 2-1 3 3 1 1 3h5l1-3 3-1-1-3 2-2-2-2 1-3-3-1-1-3Z" />
        <circle cx="11.5" cy="12" r="3" />
      </>
    ),
    library: (
      <>
        <circle cx="12" cy="12" r="6" />
        <circle cx="6" cy="7" r="3" />
        <circle cx="17" cy="7" r="3" />
        <circle cx="8" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </>
    ),
    back: <path d="m14 5-7 7 7 7M7 12h14" />,
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 10v7m0-11v1" />
      </>
    ),
    pause: <path d="M8 5v14M16 5v14" />,
    close: <path d="m5 5 14 14M5 19 19 5" />,
    trash: (
      <>
        <path d="M4 6h16M9 3h6M7 6l1 15h8l1-15M10 10v7M14 10v7" />
      </>
    ),
    undo: <path d="m8 3-5 5 5 5M3 8h10a7 7 0 0 1 0 14" />,
    redo: <path d="m16 3 5 5-5 5M21 8H11a7 7 0 0 0 0 14" />,
    // Angle brackets: the editor's Enter tank code.
    code: <path d="m8 7-5 5 5 5m8-10 5 5-5 5" />,
    share: (
      <>
        <circle cx="18" cy="5" r="3" />
        <circle cx="6" cy="12" r="3" />
        <circle cx="18" cy="19" r="3" />
        <path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4" />
      </>
    ),
    publish: <path d="M12 16V4m0 0L7 9m5-5 5 5M5 20h14" />,
    // A head and shoulders: the stand-in glyph of the menu's Profiles button.
    profile: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
      </>
    ),
    // A practice target: the stand-in glyph of the menu's Test arena button.
    target: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="4.5" />
        <circle cx="12" cy="12" r="0.8" fill="currentColor" />
      </>
    ),
    // Three sliders: the stand-in glyph of the menu's Enemy sources button.
    sliders: (
      <>
        <path d="M4 6h9m5 0h2M4 12h3m5 0h8M4 18h11m5 0h1" />
        <circle cx="15.5" cy="6" r="2.5" />
        <circle cx="9.5" cy="12" r="2.5" />
        <circle cx="17.5" cy="18" r="2.5" />
      </>
    ),
    // Two arrows going opposite ways: a remix (decisions 69, 72).
    remix: <path d="m17 3 4 4-4 4M21 7H8m-1 6-4 4 4 4m-4-4h13" />,
    // A closed padlock: the locked Remix of a boss (decision 77).
    lock: (
      <>
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </>
    ),
    // A speech bubble: the stand-in glyph of the Feedback button.
    feedback: <path d="M4 5h16v11H10l-5 4v-4H4Z" />,
    // A shop front with an awning: the stand-in glyph of the menu's Workshop button.
    workshop: (
      <>
        <path d="M3 9 5 4h14l2 5" />
        <path d="M3 9c0 2 3 2 3 0 0 2 3 2 3 0 0 2 3 2 3 0 0 2 3 2 3 0 0 2 3 2 3 0" />
        <path d="M5 12v8h14v-8" />
        <path d="M10 20v-5h4v5" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
/**
 * Disabling the focused control while a dialog is busy drops focus to BODY,
 * where the dialog's keys (Escape, Tab) no longer arrive. The dialog holds
 * focus while busy and hands it back to that control afterwards.
 */
export function useBusyFocus(root: RefObject<HTMLElement | null>, busy: boolean) {
  const held = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const active = document.activeElement;
    if (busy) {
      held.current = active instanceof HTMLElement && node.contains(active) ? active : null;
      if (!active || active === document.body || active.matches(':disabled'))
        node.focus({ preventScroll: true });
      return;
    }
    const control = held.current;
    held.current = null;
    if (
      active === node &&
      control?.isConnected &&
      node.contains(control) &&
      !control.matches(':disabled')
    )
      control.focus({ preventScroll: true });
  }, [root, busy]);
}
/** The scroll keys of a page, for a dialog's body. */
function scrollBody(box: HTMLElement | null, event: React.KeyboardEvent) {
  const body = box?.querySelector<HTMLElement>('.dialog-body');
  if (!body || event.defaultPrevented) return;
  const page = body.clientHeight * 0.9,
    by = {
      ArrowDown: 40,
      ArrowUp: -40,
      PageDown: page,
      PageUp: -page,
      ' ': event.shiftKey ? -page : page,
      End: body.scrollHeight,
      Home: -body.scrollHeight,
    }[event.key];
  if (by === undefined) return;
  event.preventDefault();
  body.scrollBy({ top: by });
}
const FloatingPanel = (props: React.ComponentProps<'div'>) => <Panel floating {...props} />;
/** The part of a `split` dialog that scrolls when the window is short. */
export function DialogBody({ className = '', ...props }: React.ComponentProps<'div'>) {
  return <div {...props} className={`dialog-body kit-scroll ${className}`} />;
}
/**
 * A window over the screen: a bubble of the UI kit. A `stage-dialog` is a whole screen in the
 * stage's box instead and brings its own look.
 */
export function Dialog({
  title,
  children,
  onClose,
  className = '',
  closeKey,
  onShortcutClose,
  active = true,
  scrimClassName = '',
  behind,
  busy = false,
  closeButton = true,
  split = false,
  describedBy,
}: {
  /**
   * The children bring their own `DialogBody`, so that what follows it (the buttons) stays in view.
   * Without it all of the content scrolls.
   */
  split?: boolean;
  /** The id of the text a screen reader reads after the title. */
  describedBy?: string;
  /** The heading's × button. Without it, Escape still closes when `onClose` is given. */
  closeButton?: boolean;
  title: string;
  children: React.ReactNode;
  onClose?: () => void;
  className?: string;
  closeKey?: string;
  onShortcutClose?: () => void;
  active?: boolean;
  scrimClassName?: string;
  /** Drawn on the scrim, under the dialog: it spans the whole window, not only the dialog's box. */
  behind?: React.ReactNode;
  /** While true, controls inside may be disabled; focus stays in the dialog. */
  busy?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Swapping dialogs must transfer keyboard focus in the same DOM commit.
  // A passive effect leaves a gap where the next key is delivered to BODY.
  useLayoutEffect(() => {
    if (!active) return;
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () =>
      focusAfterDialog(previous, () =>
        document.querySelector<HTMLElement>(`[${FOCUS_FALLBACK_ATTRIBUTE}]`),
      )?.focus({ preventScroll: true });
  }, [active]);
  useBusyFocus(ref, busy);
  const stage = className.split(' ').includes('stage-dialog'),
    Box = stage ? 'div' : FloatingPanel;
  return (
    <div
      className={`modal-scrim ${scrimClassName}`}
      aria-hidden={!active || undefined}
      inert={!active}
    >
      {behind}
      <Box
        ref={ref}
        tabIndex={-1}
        role={active ? 'dialog' : undefined}
        aria-modal={active || undefined}
        aria-label={title}
        aria-describedby={describedBy}
        className={`dialog ${className}`}
        // A pause bound to a mouse button resumes like the key does. Never the left button, which
        // works the dialog's controls.
        onMouseDown={(e) => {
          if (!e.button || mouseCode(e.button) !== closeKey || !onClose) return;
          e.preventDefault();
          (onShortcutClose ?? onClose)();
        }}
        onKeyDown={(e) => {
          const code = canonicalHotkey(e.code);
          if ((e.key === 'Escape' || code === closeKey) && onClose) {
            e.preventDefault();
            e.stopPropagation();
            if (code === closeKey && onShortcutClose) onShortcutClose();
            else onClose();
          }
          // The focus starts on the box, and it is the body in it that scrolls.
          if (e.target === ref.current) scrollBody(ref.current, e);
          if (e.key === 'Tab') {
            const nodes = Array.from(
              ref.current?.querySelectorAll<HTMLElement>(
                'button:not(:disabled),input:not(:disabled),select,textarea,a[href],[tabindex="0"]',
              ) ?? [],
            ).filter(
              (node) =>
                node.getClientRects().length && !node.closest('[inert],[aria-hidden="true"]'),
            );
            if (!nodes?.length) return;
            const first = nodes[0],
              last = nodes[nodes.length - 1];
            // A dialog opens with focus on its own container, which is before `first`: Shift+Tab
            // from there would leave the dialog, so it counts as the start like `first` does. So does
            // a panel that took the focus when it opened and says so with `data-tab-start`.
            const active = document.activeElement;
            if (
              e.shiftKey &&
              (active === first || active === ref.current || active?.hasAttribute('data-tab-start'))
            ) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && active === last) {
              e.preventDefault();
              first.focus();
            }
          }
        }}
      >
        <div className="dialog-heading">
          <h2>{title}</h2>
          {onClose && closeButton && !stage ? (
            <Pill className="dialog-close" data-round aria-label="Close" onClick={onClose}>
              <Icon name="close" size="1.2em" />
            </Pill>
          ) : null}
        </div>
        {stage || split ? children : <DialogBody>{children}</DialogBody>}
      </Box>
    </div>
  );
}
