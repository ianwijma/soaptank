'use client';
import { useState, type DragEvent } from 'react';
import {
  PART_DRAG_TYPE,
  availableCards,
  availableCategories,
  costText,
  unlockedCount,
} from '@/game/core/editor-available';
import { partById } from '@/game/data/catalog';
import type { PaletteContext } from '@/game/simulation/editor-palette';
import { Chip, Field, Pill, Well } from '../kit/kit';
import { EditorPartDetails } from './editor-part-details';
import { PartIcon } from './part-icon';

/**
 * The left dock's "Available" tab: the parts the build can use, in the game's categories, with
 * their costs. Picking a card arms it: the next click on the canvas, or a card dropped on it,
 * places the part. A card that is locked or does not fit the budget is dimmed and says why.
 */
export function EditorAvailable({
  context,
  chosen,
  onChoose,
  copies,
  message,
  placeHint = 'click or drag onto the canvas',
  details = false,
}: {
  /** What an armed part waits for (a touch screen has no click or drag). */
  placeHint?: string;
  /**
   * Show the armed part's details here (the phone: its Parts sheet covers the right dock, which
   * shows them on the desktop).
   */
  details?: boolean;
  context: PaletteContext;
  /** The part armed for placing, if any. */
  chosen: number | null;
  onChoose: (id: number | null) => void;
  /** How many parts one placing adds: the part and its mirror copies. */
  copies: number;
  /** Why the last placing was refused ('' when it was not). */
  message: string;
}) {
  const categories = availableCategories(context.avatar),
    [picked, setPicked] = useState(categories[0].id),
    category = categories.some((c) => c.id === picked) ? picked : categories[0].id,
    [query, setQuery] = useState(''),
    cards = availableCards(category, query, context),
    { unlocked, total } = unlockedCount(context),
    armed = chosen === null ? undefined : partById(chosen);

  function drag(event: DragEvent, id: number) {
    event.dataTransfer.setData(PART_DRAG_TYPE, String(id));
    event.dataTransfer.effectAllowed = 'copy';
    onChoose(id);
  }

  return (
    <div className="editor-available">
      <div className="editor-available-head">
        <span className="editor-eyebrow">Parts you have</span>
        <span className="editor-available-count">
          {unlocked} of {total} unlocked
        </span>
      </div>
      <label className="editor-find">
        <Field className="editor-find-field">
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
            placeholder="Search parts"
            aria-label="Search parts"
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
          />
        </Field>
      </label>
      <div className="editor-pills" role="group" aria-label="Part categories">
        {categories.map(({ id, label }) => (
          <Chip key={id} on={category === id} onClick={() => setPicked(id)}>
            {label}
          </Chip>
        ))}
        <Pill className="kit-chip" disabled aria-label="Boss, locked">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="5" y="11" width="14" height="9" rx="2" />
            <path d="M8 11V8a4 4 0 018 0v3" />
          </svg>
          Boss
        </Pill>
      </div>
      <Well className="editor-cards-well">
        <ul className="editor-cards" aria-label="Parts">
          {cards.length === 0 ? (
            <li className="editor-empty editor-cards-empty">
              No part here matches “{query.trim()}”.
            </li>
          ) : null}
          {cards.map((card) => (
            <li key={card.id}>
              <button
                type="button"
                className="editor-card"
                aria-pressed={chosen === card.id}
                aria-disabled={!card.placeable || undefined}
                data-locked={card.locked || undefined}
                data-part={card.id}
                draggable={card.placeable}
                onDragStart={(event) => (card.placeable ? drag(event, card.id) : undefined)}
                onClick={() => {
                  // A card armed before the budget changed can still be put down.
                  if (card.placeable || chosen === card.id)
                    onChoose(chosen === card.id ? null : card.id);
                }}
              >
                <PartIcon type={card.id} />
                <span className="editor-card-name">{card.name}</span>
                <span className="editor-card-cost">{costText(card)}</span>
                {card.note ? <span className="editor-card-note">{card.note}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      </Well>
      {message ? (
        <p className="editor-available-message" role="alert">
          {message}
        </p>
      ) : null}
      {details && armed ? <EditorPartDetails type={armed.id} /> : null}
      <p className="editor-available-foot">
        <span>
          {armed ? (
            <>
              <strong>{armed.name}</strong> adds {costText(armed)}
              {copies > 1 ? ' each' : ''}
            </>
          ) : (
            'Pick a part to place'
          )}
        </span>
        <span>{armed ? placeHint : ''}</span>
      </p>
    </div>
  );
}
