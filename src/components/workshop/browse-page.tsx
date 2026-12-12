'use client';
import { useEffect, useMemo } from 'react';
import type { WorkshopCard, WorkshopPackSummary } from '@/game/core/workshop-api';
import { NO_FILTERS, type WorkshopFilters, type WorkshopPlace } from '@/game/core/workshop-address';
import { countText, emptyText, failureText, scopeText } from '@/game/core/workshop-browse';
import { effectiveTier, listQueryOf } from '@/game/core/workshop-list';
import { rememberedTier, rememberTier } from '@/game/services/workshop-memory';
import { FilterBand } from './filter-band';
import { PackBar } from './pack-bar';
import type { Load } from './use-packs';
import { WorkshopTankCard } from './tank-card';
import { useScrollToMore, useWorkshopList } from './use-workshop-list';
import { WorkshopNotice } from './workshop-notice';

/**
 * The Browse page (mockup `browse.png` variant A; decisions 91, 97 to 100, 107): the filter band
 * over a grid of tank cards that grows as the list is scrolled. There is no Edit button on a card
 * (decision 62). It opens on the tier looked at last, "All" the first time. Everything the filters
 * say is in the address, so a reload or a link shows the same list.
 */
export function BrowsePage({
  filters,
  onPlace,
  packs,
}: {
  filters: WorkshopFilters;
  onPlace: (place: WorkshopPlace) => void;
  /** The list of weekly packs, which the screen holds for the bar, the tab and the packs page. */
  packs: Load<WorkshopPackSummary[]>;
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
  // The "Remix of" link: the exact version the tank was remixed from (decision 81).
  const openOriginal = (link: { id: string; version: number }) =>
    onPlace({ page: 'tank', id: link.id, version: link.version });
  const openPublisher = (card: WorkshopCard) => {
    if (card.publisher.id === null) return;
    onPlace({
      page: 'publisher',
      id: card.publisher.id,
      name: card.publisher.handle,
      filters: NO_FILTERS,
    });
  };

  const { scroller, end } = useScrollToMore(state, more);

  const first = state.cards.length === 0;
  return (
    <>
      <FilterBand
        filters={filters}
        tier={tier}
        search
        onFilters={(next) => onPlace({ page: 'browse', filters: next })}
      />
      {/* Before the list for the keyboard; the stylesheet draws it under the list (`order`). */}
      <PackBar list={packs} onOpen={() => onPlace({ page: 'packs', week: null })} />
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
                <WorkshopTankCard
                  card={card}
                  onOpen={open}
                  onPublisher={openPublisher}
                  onRemixOpen={openOriginal}
                />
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
