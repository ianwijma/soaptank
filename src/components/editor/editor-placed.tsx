'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import {
  applyRowAction,
  dropRows,
  dropSlot,
  matchingRows,
  placedRowViews,
  rowSelection,
  rowsInFront,
  selectedRowKeys,
  type RowAction,
  type RowClick,
} from '@/game/core/editor-placed';
import type { TankPart } from '@/game/core/types';
import type { PartSelection } from '@/game/simulation/editor-selection';
import { PartIcon } from './part-icon';
import { EditorRowMenu } from './editor-row-menu';

/** A row's height in CSS pixels: a touch target, and what the "n more in front" count divides by. */
const ROW = 44;
/** How long a finger rests on a row before it opens the menu, in milliseconds. */
const HOLD = 500;
/** A finger that moves further than this is scrolling, not holding. */
const SLOP = 8;
const ROW_DRAG_TYPE = 'application/x-soaptank-row';

interface MenuState {
  at: { x: number; y: number };
  sheet: boolean;
}

/**
 * The left dock's "Placed" tab: the parts on the tank, front first (the part drawn last is on
 * top), one row for a part and its mirror copies. Clicking selects, Ctrl or Shift adds, and the
 * selection is the canvas's own, so both show the same parts. The grip drags the selected rows to
 * a new place in the draw order; a right-click, or on a touch screen a press and hold, opens the
 * menu with the five moves.
 */
export function EditorPlaced({
  parts,
  selection,
  invalid,
  onSelect,
  onParts,
}: {
  parts: TankPart[];
  selection: PartSelection;
  invalid: ReadonlySet<string>;
  onSelect: (selection: PartSelection) => void;
  /** The parts after a reorder or a delete, as one edit. */
  onParts: (parts: TankPart[]) => void;
}) {
  const [query, setQuery] = useState('');
  const all = useMemo(() => placedRowViews(parts, selection, invalid), [parts, selection, invalid]);
  const rows = useMemo(() => matchingRows(all, query), [all, query]);
  const chosen = useMemo(() => selectedRowKeys(parts, selection), [parts, selection]);
  const searching = query.trim() !== '';

  const list = useRef<HTMLUListElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  // The row the keyboard is on (one stop in the Tab order) and the one a Shift-click starts from.
  const [focusKey, setFocusKey] = useState<string>();
  const from = useRef<string | undefined>(undefined);
  const stop = rows.some((row) => row.key === focusKey) ? focusKey : rows[0]?.key;

  const [menu, setMenu] = useState<MenuState | null>(null);
  // Touch: after a press and hold, a tap on a row adds or removes it until the mode is left.
  const [selecting, setSelecting] = useState(false);
  const hold = useRef<{ timer: number; x: number; y: number; key: string } | null>(null);
  const held = useRef(false);
  const lastPointer = useRef('mouse');

  // "n more in front": rows scrolled out above the first one in view.
  const [hidden, setHidden] = useState(0);
  const measure = useCallback(
    () => setHidden(rowsInFront(holder.current?.scrollTop ?? 0, ROW)),
    [],
  );
  useLayoutEffect(measure, [measure, rows.length]);

  // A selection made on the canvas brings its first row into view; one made here does not move it.
  const fromList = useRef(false);
  useEffect(() => {
    if (fromList.current) {
      fromList.current = false;
      return;
    }
    // A Shift range starts from the row the canvas selected last.
    from.current = chosen[chosen.length - 1];
    const first = rows.find((row) => row.selected);
    if (first)
      list.current
        ?.querySelector(`[data-key="${CSS.escape(first.key)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    // Only a changed selection moves the list, not a changed row set.
  }, [selection]);

  useEffect(() => {
    if (!selection.keys.length) setSelecting(false);
  }, [selection.keys.length]);

  function select(next: PartSelection) {
    fromList.current = true;
    onSelect(next);
  }
  function click(key: string, how: RowClick) {
    setFocusKey(key);
    select(
      rowSelection(
        parts,
        selection,
        key,
        how,
        from.current,
        rows.map((row) => row.key),
      ),
    );
    if (how !== 'range') from.current = key;
  }
  /** The focus goes to the row the keyboard was on, or the search when no row is left. */
  function focusList() {
    window.setTimeout(
      () =>
        (
          list.current?.querySelector<HTMLElement>('[data-stop]') ??
          document.querySelector<HTMLElement>('.editor-placed input')
        )?.focus(),
      0,
    );
  }
  /** The menu closed: by a key it gives the focus back to the list, by a press outside it does not. */
  function closeMenu(restore: boolean) {
    setMenu(null);
    if (restore) focusList();
  }

  /** The rows a menu item or a drag acts on: the selected ones. */
  const act = (action: RowAction) => applyRowAction(parts, action, chosen);
  const enabled = useMemo(
    () => ({
      top: applyRowAction(parts, 'top', chosen) !== parts,
      bottom: applyRowAction(parts, 'bottom', chosen) !== parts,
      up: applyRowAction(parts, 'up', chosen) !== parts,
      down: applyRowAction(parts, 'down', chosen) !== parts,
      delete: chosen.length > 0,
    }),
    [parts, chosen],
  );
  function choose(action: RowAction) {
    setMenu(null);
    const next = act(action);
    if (next !== parts) onParts(next);
    // The focus stays in the list, on a row that is still there.
    focusList();
  }

  // --- The menu ------------------------------------------------------------------------------
  function open(event: MouseEvent, key: string) {
    event.preventDefault();
    // Touch also reaches here (some browsers send a context menu after a hold): it is the hold.
    const touch = lastPointer.current !== 'mouse';
    if (held.current && touch) return;
    if (!rows.find((row) => row.key === key)?.selected) {
      from.current = key;
      select(rowSelection(parts, selection, key, 'one'));
    }
    setFocusKey(key);
    if (touch) {
      held.current = true;
      setSelecting(true);
    }
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    // The context-menu key has no pointer: the menu opens at the row.
    const keyboard = event.clientX === 0 && event.clientY === 0;
    setMenu({
      at: keyboard ? { x: box.left + 24, y: box.bottom } : { x: event.clientX, y: event.clientY },
      sheet: touch,
    });
  }
  function openByHold(key: string, x: number, y: number) {
    held.current = true;
    if (!rows.find((row) => row.key === key)?.selected) {
      from.current = key;
      select(rowSelection(parts, selection, key, 'one'));
    }
    setFocusKey(key);
    setSelecting(true);
    setMenu({ at: { x, y }, sheet: true });
  }
  function cancelHold() {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  }
  function pointerDown(event: PointerEvent, key: string) {
    lastPointer.current = event.pointerType || 'mouse';
    held.current = false;
    if (event.pointerType === 'mouse') return;
    cancelHold();
    const { clientX: x, clientY: y } = event;
    hold.current = { timer: window.setTimeout(() => openByHold(key, x, y), HOLD), x, y, key };
  }
  function pointerMove(event: PointerEvent) {
    const start = hold.current;
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > SLOP) cancelHold();
  }

  // --- Clicks and keys -----------------------------------------------------------------------
  function onRowClick(event: MouseEvent, key: string) {
    // The tap that ends a press and hold is not a click of its own.
    if (held.current) {
      held.current = false;
      return;
    }
    click(
      key,
      event.shiftKey
        ? 'range'
        : event.ctrlKey || event.metaKey || (selecting && lastPointer.current !== 'mouse')
          ? 'toggle'
          : 'one',
    );
  }
  function onRowKeyDown(event: KeyboardEvent, index: number) {
    const to =
      event.key === 'ArrowDown'
        ? index + 1
        : event.key === 'ArrowUp'
          ? index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? rows.length - 1
              : -1;
    if (to < 0) return;
    event.preventDefault();
    const next = rows[Math.max(0, Math.min(rows.length - 1, to))];
    setFocusKey(next.key);
    list.current
      ?.querySelector<HTMLElement>(`[data-key="${CSS.escape(next.key)}"] button`)
      ?.focus();
  }

  // --- Dragging a grip -----------------------------------------------------------------------
  const [drag, setDrag] = useState<{ rows: Set<number>; keys: string[] } | null>(null);
  const [over, setOver] = useState<{ index: number; lower: boolean } | null>(null);
  function dragStart(event: DragEvent, key: string) {
    // A row that is not selected is dragged alone; a selected one takes the whole selection.
    const keys = rows.find((row) => row.key === key)?.selected ? chosen : [key];
    if (keys !== chosen) {
      from.current = key;
      select(rowSelection(parts, selection, key, 'one'));
    }
    event.dataTransfer.setData(ROW_DRAG_TYPE, keys.join(' '));
    event.dataTransfer.effectAllowed = 'move';
    const item = (event.currentTarget as HTMLElement).closest('li');
    if (item) event.dataTransfer.setDragImage(item, 16, ROW / 2);
    setDrag({ rows: new Set(all.flatMap((row, i) => (keys.includes(row.key) ? [i] : []))), keys });
  }
  function dragOver(event: DragEvent) {
    if (!drag) return;
    const item = (event.target as HTMLElement).closest<HTMLElement>('li[data-index]');
    if (!item) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = item.getBoundingClientRect(),
      index = Number(item.dataset.index),
      lower = event.clientY > box.top + box.height / 2;
    if (over?.index !== index || over.lower !== lower) setOver({ index, lower });
  }
  function drop(event: DragEvent) {
    if (!drag || !over) return;
    event.preventDefault();
    const next = dropRows(parts, drag.keys, dropSlot(drag.rows, over.index, over.lower));
    endDrag();
    if (next !== parts) onParts(next);
  }
  function endDrag() {
    setDrag(null);
    setOver(null);
  }

  return (
    <div className="editor-placed">
      <div className="editor-available-head">
        <span className="editor-eyebrow">Placed on the tank</span>
        <span className="editor-placed-count">
          {parts.length} {parts.length === 1 ? 'part' : 'parts'}
        </span>
      </div>
      <label className="editor-search">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4-4" />
        </svg>
        <input
          type="search"
          value={query}
          placeholder="Search placed parts"
          aria-label="Search placed parts"
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {selecting ? (
        <p className="editor-placed-mode" role="status">
          <span>
            {chosen.length} {chosen.length === 1 ? 'part' : 'parts'} selected
          </span>
          <button type="button" onClick={() => setMenu({ at: { x: 0, y: 0 }, sheet: true })}>
            Actions
          </button>
          <button type="button" onClick={() => setSelecting(false)}>
            Done
          </button>
        </p>
      ) : (
        <p className="editor-placed-order" aria-hidden="true">
          <span>Front</span> drawn last
        </p>
      )}
      <div className="editor-placed-frame">
        {hidden > 0 ? (
          <span className="editor-placed-more" aria-hidden="true">
            {hidden} more in front
          </span>
        ) : null}
        <div ref={holder} className="editor-placed-scroll" onScroll={measure}>
          <ul
            ref={list}
            className="editor-placed-list"
            aria-label="Placed parts, front first"
            onDragOver={dragOver}
            onDrop={drop}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
            }}
          >
            {rows.length === 0 ? (
              <li className="editor-empty">
                {searching
                  ? `No placed part matches “${query.trim()}”.`
                  : 'Nothing is placed yet. Pick a part in the Available tab.'}
              </li>
            ) : null}
            {rows.map((row, i) => {
              const index = all.findIndex((r) => r.key === row.key);
              return (
                <li
                  key={row.key}
                  className="editor-row"
                  data-key={row.key}
                  data-index={index}
                  data-selected={row.selected || undefined}
                  data-invalid={row.invalid || undefined}
                  data-dragging={drag?.rows.has(index) || undefined}
                  data-drop={
                    over && over.index === index && !drag?.rows.has(index)
                      ? over.lower
                        ? 'after'
                        : 'before'
                      : undefined
                  }
                  onContextMenu={(event) => open(event, row.key)}
                >
                  <span
                    className="editor-row-grip"
                    draggable={!searching}
                    title={searching ? 'Clear the search to drag rows' : 'Drag to reorder'}
                    aria-hidden="true"
                    onDragStart={(event) => dragStart(event, row.key)}
                    onDragEnd={endDrag}
                  >
                    <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor">
                      <circle cx="2.5" cy="3" r="1.4" />
                      <circle cx="7.5" cy="3" r="1.4" />
                      <circle cx="2.5" cy="8" r="1.4" />
                      <circle cx="7.5" cy="8" r="1.4" />
                      <circle cx="2.5" cy="13" r="1.4" />
                      <circle cx="7.5" cy="13" r="1.4" />
                    </svg>
                  </span>
                  <button
                    type="button"
                    className="editor-row-main"
                    aria-pressed={row.selected}
                    tabIndex={row.key === stop ? 0 : -1}
                    data-stop={row.key === stop ? '' : undefined}
                    onFocus={() => setFocusKey(row.key)}
                    onClick={(event) => onRowClick(event, row.key)}
                    onKeyDown={(event) => onRowKeyDown(event, i)}
                    onPointerDown={(event) => pointerDown(event, row.key)}
                    onPointerMove={pointerMove}
                    onPointerUp={cancelHold}
                    onPointerCancel={cancelHold}
                  >
                    <PartIcon type={row.type} />
                    <span className="editor-row-text">
                      <span className="editor-row-name">{row.name}</span>
                      <span className="editor-row-spot">
                        {row.x}, {row.y}
                      </span>
                    </span>
                    {row.copies > 0 ? (
                      <span
                        className="editor-row-mirror"
                        title={`${row.copies} mirror ${row.copies === 1 ? 'copy' : 'copies'}`}
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <circle cx="8" cy="12" r="5" />
                          <circle cx="16" cy="12" r="5" />
                        </svg>
                        <span className="editor-sr">
                          with {row.copies} mirror {row.copies === 1 ? 'copy' : 'copies'}
                        </span>
                      </span>
                    ) : null}
                    {row.invalid ? (
                      <span className="editor-row-invalid" title="Past the edge">
                        <span aria-hidden="true">!</span>
                        <span className="editor-sr">past the edge</span>
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <p className="editor-placed-order editor-placed-back" aria-hidden="true">
        <span>Back</span> drawn first
      </p>
      <p className="editor-placed-help">
        <span>Ctrl-click or Shift-click selects several. Drag a grip to reorder.</span>
        <span>Right-click for the menu; on a touch screen press and hold.</span>
      </p>
      {menu ? (
        <EditorRowMenu
          at={menu.at}
          sheet={menu.sheet}
          count={chosen.length}
          enabled={enabled}
          onAction={choose}
          onClose={closeMenu}
        />
      ) : null}
    </div>
  );
}
