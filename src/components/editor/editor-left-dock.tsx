'use client';
import { useState } from 'react';

type Tab = 'available' | 'placed';

/**
 * The left dock: pill tabs for the parts available and the parts placed on the tank. Each tab is
 * an empty slot here; the lists come with the steps that build them.
 */
export function EditorLeftDock({ placed }: { placed: number }) {
  const [tab, setTab] = useState<Tab>('available');
  const tabs: [Tab, string][] = [
    ['available', 'Available'],
    ['placed', 'Placed'],
  ];
  return (
    <aside className="editor-dock editor-left-dock" aria-label="Parts">
      <div className="editor-tabs" role="tablist" aria-label="Parts">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`editor-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`editor-panel-${id}`}
            className="editor-tab"
            onClick={() => setTab(id)}
          >
            {label}
            {id === 'placed' ? <span className="editor-count">{placed}</span> : null}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`editor-panel-${tab}`}
        aria-labelledby={`editor-tab-${tab}`}
        className="editor-dock-body"
      >
        <p className="editor-empty">
          {tab === 'available'
            ? 'The parts you have are listed here.'
            : 'The parts on the tank are listed here.'}
        </p>
      </div>
    </aside>
  );
}
