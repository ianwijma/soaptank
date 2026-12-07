'use client';
import { useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { EditorAvailable } from './editor-available';

type Tab = 'available' | 'placed';
const TABS: [Tab, string][] = [
  ['available', 'Available'],
  ['placed', 'Placed'],
];
const EMPTY = 'The parts on the tank are listed here.';

/**
 * The left dock: pill tabs for the parts available and the parts placed on the tank. The
 * available tab lists the parts to place; the placed tab is still an empty slot. The tabs follow
 * the usual pattern: one stop in the Tab order, arrow keys and Home/End move between them.
 */
export function EditorLeftDock({
  placed,
  available,
}: {
  placed: number;
  available: ComponentProps<typeof EditorAvailable>;
}) {
  const [tab, setTab] = useState<Tab>('available');
  const buttons = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  function choose(next: Tab) {
    setTab(next);
    buttons.current[next]?.focus();
  }
  function onKeyDown(event: KeyboardEvent) {
    const at = TABS.findIndex(([id]) => id === tab);
    const target =
      event.key === 'ArrowRight'
        ? (at + 1) % TABS.length
        : event.key === 'ArrowLeft'
          ? (at + TABS.length - 1) % TABS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? TABS.length - 1
              : -1;
    if (target < 0) return;
    event.preventDefault();
    choose(TABS[target][0]);
  }
  return (
    <aside className="editor-dock editor-left-dock" aria-label="Parts">
      <div className="editor-tabs" role="tablist" aria-label="Parts" onKeyDown={onKeyDown}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            ref={(element) => {
              buttons.current[id] = element;
            }}
            type="button"
            role="tab"
            id={`editor-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`editor-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className="editor-tab"
            onClick={() => setTab(id)}
          >
            {label}
            {id === 'placed' ? <span className="editor-count">{placed}</span> : null}
          </button>
        ))}
      </div>
      {TABS.map(([id]) => (
        <div
          key={id}
          role="tabpanel"
          id={`editor-panel-${id}`}
          aria-labelledby={`editor-tab-${id}`}
          className="editor-dock-body"
          hidden={tab !== id}
        >
          {id === 'available' ? (
            <EditorAvailable {...available} />
          ) : (
            <p className="editor-empty">{EMPTY}</p>
          )}
        </div>
      ))}
    </aside>
  );
}
