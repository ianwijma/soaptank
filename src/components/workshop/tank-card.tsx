'use client';
import type { MouseEvent, ReactNode } from 'react';
import {
  DELETED_USER,
  cardWeaponLines,
  tankCardFacts,
  type TankCardFacts,
} from '@/game/core/workshop-card';
import type { WorkshopCard } from '@/game/core/workshop-api';
import type { TankDesign } from '@/game/core/types';
import { remixLineOfWorkshop, type RemixLine } from '@/game/core/workshop-tank-page';
import { TankPreview } from '../tank-preview';
import { Icon } from '../ui';
import { useCardDesign } from './use-card-design';
import './workshop.css';

/** The square the tank is drawn in, in card pixels. */
export const CARD_ART_SIZE = 96;

/**
 * The one tank card of the workshop (mockup `browse.png` variant A, decisions 91 and 119): the
 * upgrade screen's glass card grown a uses strip. The Browse grid, the publisher page and the
 * library show tanks with it; there is no second card. The picture is the shared renderer's
 * (`TankPreview`), drawn once the card scrolls into view, so a long list holds no canvas per card.
 *
 * The card opens its tank (`onOpen`) when pressed anywhere. The publisher's name opens the
 * publisher (`onPublisher`) and is plain text for a deleted account (decision 73) or when the page
 * has nowhere to send it.
 */
export function WorkshopTankCard({
  card,
  onOpen,
  onPublisher,
  hidden = false,
  corner,
  tank,
  facts: given,
  mark,
  remix,
  onRemixOpen,
  className,
  children,
}: {
  card: WorkshopCard;
  onOpen?: (card: WorkshopCard) => void;
  onPublisher?: (card: WorkshopCard) => void;
  /** A tank its publisher hid (shown only on the publisher's own page): drawn faded and dashed. */
  hidden?: boolean;
  /** A button in the card's top corner (the eye of the publisher's own page). */
  corner?: ReactNode;
  /**
   * The library's use of the card (decision 119): the tank to draw when the caller already holds
   * it (`null`: it cannot be drawn), instead of reading the card's code.
   */
  tank?: TankDesign | null;
  /** The facts to print when the caller has its own (the library's figures it does not hold). */
  facts?: TankCardFacts;
  /** A mark under the publisher's name, such as "Subscribed"; `''` keeps the room of a mark. */
  mark?: string;
  /**
   * The "Remix of" line when the caller works it out (the library, whose links wait for the
   * original to be found); `null` for none. Left out, the card's own Workshop mark is read.
   */
  remix?: RemixLine | null;
  /** The link of the remix line was pressed: open that exact version of the original. */
  onRemixOpen?: (link: { id: string; version: number }) => void;
  /** An extra class, for the library's own handles on a card. */
  className?: string;
  /** The action strip under the card (the library's own links, or the version button). */
  children?: ReactNode;
}) {
  const facts = given ?? tankCardFacts(card),
    read = useCardDesign(tank === undefined ? card.code : null),
    design = tank === undefined ? read : tank,
    // A card with its own facts (the library's) links the name only when it knows the publisher's
    // page: a tank of the player's own, or an old subscription, has none to open.
    // The line "Remix of ..." under the author: the caller's (the library resolves its links), else
    // the Workshop's own mark on the card.
    line = remix === undefined ? remixLineOfWorkshop(card.remixOf) : remix,
    linked = !!facts.publisher && !!onPublisher && (!given || card.publisher.id !== null);
  return (
    <article
      className={className ? `wk-card ${className}` : 'wk-card'}
      data-testid="workshop-card"
      data-tank-id={card.id}
      data-hidden={hidden || undefined}
      data-open={onOpen ? 'true' : undefined}
      onClick={onOpen ? () => onOpen(card) : undefined}
    >
      <header className="wk-card-head">
        <span className="wk-card-name">
          {onOpen ? (
            <button
              type="button"
              className="wk-card-title"
              // The article already opens the tank; this button is the keyboard's way in.
              onClick={(e: MouseEvent) => {
                e.stopPropagation();
                onOpen(card);
              }}
            >
              {facts.name}
            </button>
          ) : (
            <b className="wk-card-title">{facts.name}</b>
          )}
          <small>
            by{' '}
            {linked ? (
              <button
                type="button"
                className="wk-card-publisher"
                onClick={(e: MouseEvent) => {
                  e.stopPropagation();
                  onPublisher(card);
                }}
              >
                {facts.publisher}
              </button>
            ) : (
              <span className="wk-card-publisher">{facts.publisher ?? DELETED_USER}</span>
            )}
          </small>
          {line ? (
            <small className="wk-card-remix" data-testid="card-remix">
              <Icon name="remix" size={11} />
              {line.link ? (
                <>
                  {'Remix of '}
                  <button
                    type="button"
                    className="wk-card-publisher"
                    onClick={(e: MouseEvent) => {
                      e.stopPropagation();
                      if (line.link) onRemixOpen?.(line.link);
                    }}
                  >
                    {line.text.slice('Remix of '.length)}
                  </button>
                </>
              ) : (
                line.text
              )}
            </small>
          ) : null}
          {mark === undefined ? null : mark === '' ? (
            // The room of a mark, left empty: a row of cards then starts its pictures level. The
            // child is a no-break space (U+00A0), which keeps the pill as tall as one with a word.
            <span className="wk-pill wk-pill-mark wk-pill-gap" aria-hidden="true">
              {' '}
            </span>
          ) : (
            <span className="wk-pill wk-pill-mark">{mark}</span>
          )}
        </span>
        <span className="wk-card-rating">
          <b data-testid="card-tier">{facts.tierLabel}</b>
          {facts.fromLevel ? <small>{facts.fromLevel}</small> : null}
        </span>
        {corner ? <span className="wk-card-corner">{corner}</span> : null}
      </header>
      <div className="wk-card-art">
        {design ? (
          <TankPreview tank={design} size={CARD_ART_SIZE} tapPlays={!onOpen} />
        ) : (
          <span
            className="wk-card-blank"
            role={design === null ? 'img' : undefined}
            aria-label={design === null ? 'This tank cannot be drawn' : undefined}
          >
            {design === null ? '?' : ''}
          </span>
        )}
        <span className="wk-card-roles">
          {facts.roles.map((role) => (
            <span
              key={role}
              className={`wk-pill${role === 'Enemy' || role === 'Boss' ? ' wk-pill-enemy' : ''}`}
            >
              {role}
            </span>
          ))}
        </span>
        {facts.version ? <span className="wk-pill wk-pill-ver">{facts.version}</span> : null}
      </div>
      <div className="wk-card-uses">
        <span>
          <b data-testid="card-uses-total">{facts.usesTotal}</b> uses overall
        </span>
        {facts.usesRecent === null ? null : (
          <span>
            <b data-testid="card-uses-recent">{facts.usesRecent}</b> last 30 days
          </span>
        )}
      </div>
      <div className="wk-card-info">
        {design ? (
          cardWeaponLines(design).map((line) => (
            <span key={line.label} className="wk-card-line">
              <i>{line.label}:</i> {line.text}
            </span>
          ))
        ) : (
          <span className="wk-card-line">{design === null ? 'Weapons unknown' : ' '}</span>
        )}
      </div>
      {children ? (
        // The strip is the card's own buttons: a press on it is not a press on the card.
        <div className="wk-card-actions" onClick={(e: MouseEvent) => e.stopPropagation()}>
          {children}
        </div>
      ) : null}
    </article>
  );
}
