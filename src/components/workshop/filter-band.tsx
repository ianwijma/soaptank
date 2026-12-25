'use client';
import { useEffect, useRef, useState } from 'react';
import {
  SEARCH_DEBOUNCE_MS,
  SORT_CHOICES,
  TIER_CHOICES,
  TYPE_CHOICES,
} from '@/game/core/workshop-browse';
import { cleanSearch, type WorkshopFilters } from '@/game/core/workshop-address';
import { Chip, Field, Panel } from '../kit/kit';

/**
 * The tier row: "All" first (decision 107), then the tiers. The Browse band and My tanks (decision
 * 130) both use it; it names the tier shown and says which one a press chose.
 */
export function TierRow({
  tier,
  onTier,
}: {
  tier: number | 'all';
  onTier: (choice: number | 'all') => void;
}) {
  return (
    <>
      <span className="editor-eyebrow">Tier</span>
      <div className="wk-tiers" role="group" aria-label="Tier">
        {TIER_CHOICES.map((choice) => (
          <Chip
            key={choice}
            className="wk-tier"
            on={tier === choice}
            aria-label={choice === 'all' ? 'All tiers' : `Tier ${choice}`}
            onClick={() => onTier(choice)}
          >
            {choice === 'all' ? 'All' : choice}
          </Chip>
        ))}
      </div>
    </>
  );
}

/**
 * The filters of a workshop list, as a glass band: tier buttons with "All" first (decision 107),
 * the type pills (decision 99), the sorts, and, where `search` is set, one search box over tank
 * names and publisher handles (decision 98). Browse and the publisher page use the same band. It
 * is built from the editor's own chips and search field. The tier shown is `tier` (the address's,
 * or the one looked at last); a press names it in the address from then on.
 */
export function FilterBand({
  filters,
  tier,
  search,
  onFilters,
}: {
  filters: WorkshopFilters;
  tier: number | 'all';
  /** The search box is part of Browse only; the publisher page has none (the plan names none). */
  search: boolean;
  onFilters: (next: WorkshopFilters) => void;
}) {
  // What is typed shows at once; the address gets it after a pause, so a word is one step of Back.
  const [text, setText] = useState(filters.q);
  const typed = useRef(filters.q);
  const latest = useRef({ filters, tier, onFilters });
  latest.current = { filters, tier, onFilters };
  // Back and Forward bring another search: the box shows it (and the box's own echo is left alone).
  useEffect(() => {
    if (cleanSearch(typed.current) !== filters.q) {
      typed.current = filters.q;
      setText(filters.q);
    }
  }, [filters.q]);
  useEffect(() => {
    if (!search || cleanSearch(text) === latest.current.filters.q) return;
    const timer = setTimeout(() => {
      const { filters: now, tier: shown, onFilters: change } = latest.current;
      // The tier on show is named with the search, so a search is a step on one list.
      change({ ...now, tier: now.tier ?? shown, q: cleanSearch(text) });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, search]);
  return (
    <section className="wk-band" aria-label="Filters">
      <Panel>
        <div className="wk-band-row">
          <TierRow tier={tier} onTier={(choice) => onFilters({ ...filters, tier: choice })} />
          <span className="editor-eyebrow">Type</span>
          <div className="wk-types" role="group" aria-label="Type">
            {TYPE_CHOICES.map((choice) => (
              <Chip
                key={choice.label}
                on={filters.type === choice.value}
                onClick={() =>
                  onFilters({ ...filters, tier: filters.tier ?? tier, type: choice.value })
                }
              >
                {choice.label}
              </Chip>
            ))}
          </div>
        </div>
        <div className="wk-band-row">
          {search ? (
            <label className="wk-search">
              <Field>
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
                  value={text}
                  maxLength={64}
                  placeholder="Search tanks and publishers"
                  aria-label="Search tanks and publishers"
                  autoComplete="off"
                  onChange={(event) => {
                    typed.current = event.target.value;
                    setText(event.target.value);
                  }}
                />
              </Field>
            </label>
          ) : null}
          <span className="editor-eyebrow">Sort</span>
          <div className="wk-sorts" role="group" aria-label="Sort">
            {SORT_CHOICES.map((choice) => (
              <Chip
                key={choice.value}
                on={filters.sort === choice.value}
                onClick={() =>
                  onFilters({ ...filters, tier: filters.tier ?? tier, sort: choice.value })
                }
              >
                {choice.label}
              </Chip>
            ))}
          </div>
        </div>
      </Panel>
    </section>
  );
}
