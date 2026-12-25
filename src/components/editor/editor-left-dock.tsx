'use client';
import { useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { Chip, Panel } from '../kit/kit';
import { EditorAvailable } from './editor-available';
import { EditorPlaced } from './editor-placed';

type Tab = 'available' | 'placed';
const TABS: [Tab, string][] = [
  ['available', 'Available'],
  ['placed', 'Placed'],
];

/**
 * The left dock: pill tabs for the parts available and the parts placed on the tank. The
 * available tab lists the parts to place; the placed tab lists the parts on the tank in draw
 * order. The tabs follow the usual pattern: one stop in the Tab order, arrow keys and Home/End
 * move between them.
 */
export function EditorLeftDock({
  placed,
  available,
}: {
  placed: ComponentProps<typeof EditorPlaced>;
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
      <Panel className="editor-dock-panel">
        <div className="editor-tabs" role="tablist" aria-label="Parts" onKeyDown={onKeyDown}>
          {TABS.map(([id, label]) => (
            <Chip
              key={id}
              ref={(element) => {
                buttons.current[id] = element;
              }}
              role="tab"
              id={`editor-tab-${id}`}
              on={tab === id}
              aria-controls={`editor-panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
            >
              {label}
              {id === 'placed' ? <span className="editor-count">{placed.parts.length}</span> : null}
            </Chip>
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
            {id === 'available' ? <EditorAvailable {...available} /> : <EditorPlaced {...placed} />}
          </div>
        ))}
      </Panel>
    </aside>
  );
}
