'use client';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Chip, Panel } from '../kit/kit';

type Tab = 'parts' | 'placed' | 'edit' | 'stats';

const ICON: Record<Tab, ReactNode> = {
  parts: (
    <>
      <circle cx="7" cy="7" r="3.5" />
      <circle cx="17" cy="7.5" r="2.5" />
      <circle cx="8" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="16.5" r="3.5" />
    </>
  ),
  placed: <path d="m12 3 9 5-9 5-9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />,
  edit: <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19Zm10-13 3 3" />,
  stats: <path d="M6 20V10m6 10V4m6 16v-7" />,
};
const LABEL: Record<Tab, string> = {
  parts: 'Parts',
  placed: 'Placed',
  edit: 'Edit',
  stats: 'Stats',
};
const TABS: Tab[] = ['parts', 'placed', 'edit', 'stats'];

/**
 * The phone's lower half (decision 21: everything the desktop has): a sheet that holds one of the
 * four sections and a tab bar under it (Parts, Placed, Edit, Stats). A tap on another tab opens
 * its sheet; a tap on the open tab folds the sheet away, so the canvas gets the room. The tabs
 * follow the usual pattern: one stop in the Tab order, arrow keys and Home/End move between them.
 * Every section stays mounted while it is hidden, so a search or a category is still there on the
 * way back from another tab (turning the phone builds the other layout, which starts them over;
 * the build, the selection and the part armed for placing live in the screen and stay). The two parts sit in their own grid rows (`sheet`, `bar`) of the screen.
 */
export function EditorPhoneTabs({
  placedCount,
  panels,
}: {
  /** The number on the Placed tab. */
  placedCount: number;
  panels: Record<Tab, ReactNode>;
}) {
  const [tab, setTab] = useState<Tab>('parts');
  const [open, setOpen] = useState(true);
  const buttons = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  function choose(next: Tab) {
    // The open tab folds the sheet; any other tab opens its own.
    setOpen(next === tab ? !open : true);
    setTab(next);
  }
  function onKeyDown(event: KeyboardEvent) {
    const at = TABS.indexOf(tab);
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
    // Moving with the arrows opens the sheet; only a tap on the open tab folds it.
    setTab(TABS[target]);
    setOpen(true);
    buttons.current[TABS[target]]?.focus();
  }
  return (
    <>
      <Panel className="editor-phone-frame" hidden={!open}>
        <section className="editor-phone-sheet" hidden={!open} aria-label="Editor section">
          {TABS.map((id) => (
            <div
              key={id}
              role="tabpanel"
              id={`editor-phone-panel-${id}`}
              aria-labelledby={`editor-phone-tab-${id}`}
              className="editor-phone-panel"
              hidden={tab !== id}
            >
              {panels[id]}
            </div>
          ))}
        </section>
      </Panel>
      <Panel
        className="editor-phone-bar"
        role="tablist"
        aria-label="Editor sections"
        onKeyDown={onKeyDown}
      >
        {TABS.map((id) => (
          <Chip
            key={id}
            ref={(element) => {
              buttons.current[id] = element;
            }}
            role="tab"
            id={`editor-phone-tab-${id}`}
            on={tab === id}
            aria-controls={`editor-phone-panel-${id}`}
            aria-expanded={tab === id ? open : undefined}
            tabIndex={tab === id ? 0 : -1}
            className="editor-phone-tab"
            onClick={() => choose(id)}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              {ICON[id]}
            </svg>
            {LABEL[id]}
            {id === 'placed' ? <span className="editor-count">{placedCount}</span> : null}
          </Chip>
        ))}
      </Panel>
    </>
  );
}
