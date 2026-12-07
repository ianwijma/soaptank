'use client';
import { useEffect, useMemo, useRef } from 'react';
import type { WorkshopCard } from '@/game/core/workshop-api';
import { NO_FILTERS, type WorkshopFilters, type WorkshopPlace } from '@/game/core/workshop-address';
import { countText, emptyText, failureText, scopeText } from '@/game/core/workshop-browse';
import { effectiveTier, listQueryOf } from '@/game/core/workshop-list';
import { rememberedTier, rememberTier } from '@/game/services/workshop-memory';
import { FilterBand } from './filter-band';
import { WorkshopTankCard } from './tank-card';
import { useWorkshopList } from './use-workshop-list';
import { WorkshopNotice } from './workshop-notice';

/** How far before the end of the list the next page is asked for, in pixels. */
const MORE_MARGIN = 600;

/**
 * The Browse page (mockup `browse.png` variant A; decisions 91, 97 to 100, 107): the filter band
 * over a grid of tank cards that grows as the list is scrolled. There is no Edit button on a card
 * (decision 62). It opens on the tier looked at last, "All" the first time. Everything the filters
 * say is in the address, so a reload or a link shows the same list.
 */
export function BrowsePage({
  filters,
  onPlace,
}: {
  filters: WorkshopFilters;
  onPlace: (place: WorkshopPlace) => void;
}) {
  // The tier looked at last is read once per visit; a tier chosen from now on is in the address.
  const remembered = useMemo(() => rememberedTier(), []);
  const tier = effectiveTier(filters.tier, remembered);
  const { state, failure, more } = useWorkshopList(
    useMemo(() => listQueryOf(filters, tier), [filters, tier]),
  );
  // A tier that was chosen is the one to open on next time (decision 97).
  useEffect(() => {
    if (filters.tier !== null) rememberTier(filters.tier);
  }, [filters.tier]);
  const open = (card: WorkshopCard) => onPlace({ page: 'tank', id: card.id, version: null });
  const openPublisher = (card: WorkshopCard) => {
    if (card.publisher.id === null) return;
    onPlace({
      page: 'publisher',
      id: card.publisher.id,
      name: card.publisher.handle,
      filters: NO_FILTERS,
    });
  };

  // The list is its own scroller, so it is the watcher's root (a margin only widens a root's edge).
  const scroller = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = end.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(
      (entries) => {
        // A failed call is asked again by the button only, never by the end of the list.
        if (state.status === 'ready' && entries.some((entry) => entry.isIntersecting)) more();
      },
      { root: scroller.current, rootMargin: `0px 0px ${MORE_MARGIN}px 0px` },
    );
    watch.observe(node);
    return () => watch.disconnect();
    // `more` is a new function each render and only calls the list.
  }, [state.key, state.status, state.cards.length]);

  const first = state.cards.length === 0;
  return (
    <>
      <FilterBand
        filters={filters}
        tier={tier}
        search
        onFilters={(next) => onPlace({ page: 'browse', filters: next })}
      />
      <div
        ref={scroller}
        className="wk-list"
        data-testid="workshop-list"
        data-status={state.status}
      >
        {state.total !== null && !first ? (
          <p className="wk-count" data-testid="workshop-count">
            {countText(state.total)} {scopeText(tier)}
          </p>
        ) : null}
        {state.status === 'failed' && first ? (
          <WorkshopNotice
            testId="workshop-failed"
            title={failureText(failure).title}
            action="Try again"
            onAction={more}
          >
            {failureText(failure).body}
          </WorkshopNotice>
        ) : state.status === 'ready' && first ? (
          <WorkshopNotice testId="workshop-empty" title={emptyText(filters, tier).title}>
            {emptyText(filters, tier).body}
          </WorkshopNotice>
        ) : (
          <ul className="wk-grid">
            {state.cards.map((card) => (
              <li key={card.id}>
                <WorkshopTankCard card={card} onOpen={open} onPublisher={openPublisher} />
              </li>
            ))}
          </ul>
        )}
        {state.status === 'loading' ? (
          <p className="wk-more" role="status">
            Loading tanks…
          </p>
        ) : null}
        {state.status === 'failed' && !first ? (
          <div className="wk-more">
            <p>{failureText(failure).title}.</p>
            <button type="button" className="editor-pill" onClick={more}>
              Try again
            </button>
          </div>
        ) : null}
        <div ref={end} className="wk-end" aria-hidden="true" />
      </div>
    </>
  );
}
