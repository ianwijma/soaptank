'use client';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { rowMenuItems, type RowAction } from '@/game/core/editor-placed';

/** A little room kept between the menu and the window's edge, in CSS pixels. */
const MARGIN = 8;

/**
 * The placed-parts menu (decision 36): five items on the selected rows, opened by a right-click,
 * the context-menu key or, on a touch screen, a press and hold (then as a sheet at the bottom).
 * Arrow keys move through the items, Escape or a press outside closes it. An item that would
 * change nothing (a row already at the front) is dimmed.
 */
export function EditorRowMenu({
  at,
  sheet,
  count,
  enabled,
  onAction,
  onClose,
}: {
  /** Where the pointer was, in window pixels (ignored for a sheet). */
  at: { x: number; y: number };
  /** Drawn as a sheet at the bottom of the window. */
  sheet: boolean;
  /** Rows selected. */
  count: number;
  /** Which items do something. */
  enabled: Record<RowAction, boolean>;
  onAction: (action: RowAction) => void;
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number }>();
  const items = rowMenuItems(count);

  // Inside the window: below and right of the pointer, moved back when it would run out.
  useLayoutEffect(() => {
    const box = menu.current?.getBoundingClientRect();
    if (!box || sheet) return;
    setPlace({
      left: Math.max(MARGIN, Math.min(at.x, window.innerWidth - box.width - MARGIN)),
      top: Math.max(MARGIN, Math.min(at.y, window.innerHeight - box.height - MARGIN)),
    });
  }, [at, sheet, count]);

  useEffect(() => {
    const buttons = () => [...(menu.current?.querySelectorAll('button') ?? [])];
    (buttons().find((b) => !b.disabled) ?? buttons()[0])?.focus();
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) onClose();
    };
    // The window moving under the menu (resize, scroll of the page) closes it, as a menu does.
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      onClose();
      return;
    }
    const buttons = [...(menu.current?.querySelectorAll('button') ?? [])].filter(
        (b) => !b.disabled,
      ),
      current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const target =
      event.key === 'ArrowDown'
        ? (current + 1) % buttons.length
        : event.key === 'ArrowUp'
          ? (current + buttons.length - 1) % buttons.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? buttons.length - 1
              : -1;
    if (target < 0 || !buttons.length) return;
    event.preventDefault();
    buttons[target].focus();
  }

  return (
    <div
      ref={menu}
      className="editor-row-menu"
      role="menu"
      aria-label={count > 1 ? `${count} parts selected` : 'Part'}
      data-sheet={sheet || undefined}
      style={sheet ? undefined : { left: place?.left ?? at.x, top: place?.top ?? at.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      <p className="editor-row-menu-head" aria-hidden="true">
        {count > 1 ? `${count} parts selected` : '1 part selected'}
      </p>
      {items.map(({ action, label }) => (
        <button
          key={action}
          type="button"
          role="menuitem"
          className="editor-row-menu-item"
          data-action={action}
          disabled={!enabled[action]}
          onClick={() => onAction(action)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
