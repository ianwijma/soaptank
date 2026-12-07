'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { UpgradeMenu } from '@/game/services/upgrade-menu';
import type { TankDesign } from '@/game/core/types';
import { BUILTIN_TANK_IDS } from '@/game/core/profile-validation';
import { upgradeWeaponLine } from '@/game/core/upgrade-screen';
import {
  BROWSE_FILTERS,
  filterTanks,
  groupByTier,
  favoriteTanksOf,
  type BrowseFilter,
  type TierGroup,
} from '@/game/core/upgrade-list';
import type { UsableTank } from '@/game/simulation/usable-tanks';
import { Dialog, Icon } from './ui';
import { TankPreview } from './tank-preview';

/** How many favorites the row on the main screen names; the rest are in the Browse list. */
const FAVORITE_CHIPS = 6;

/** The three weapon lines of a tank, named in full: primary, secondary and passive. */
function WeaponLines({ tank, className }: { tank: TankDesign; className: string }) {
  return (
    <span className={className}>
      {(
        [
          ['Primary', 2],
          ['Secondary', 3],
          ['Passive', 5],
        ] as const
      ).map(([label, category]) => (
        <span key={label} className="upgrade-line">
          <i>{label}:</i> {upgradeWeaponLine(tank, category)}
        </span>
      ))}
    </span>
  );
}

/** The star that marks a tank as a favorite. A sibling of the tank's own button, never inside it. */
function Star({
  tank,
  on,
  disabled,
  onToggle,
}: {
  tank: TankDesign;
  on: boolean;
  disabled: boolean;
  onToggle: (tank: TankDesign) => void;
}) {
  return (
    <button
      type="button"
      className="upgrade-star"
      aria-pressed={on}
      aria-label={`Favorite ${tank.name}`}
      disabled={disabled}
      data-on={on}
      onClick={() => onToggle(tank)}
    >
      <span aria-hidden="true">{on ? '★' : '☆'}</span>
    </button>
  );
}

/**
 * The upgrade screen (plan, workstream H, "As the player's tank"; mockup variant 3B): the tanks
 * the run suggests come first, as four cards, then the player's favorites and one Browse button
 * that opens the list of every tank the player can use. The in-run Edit menu has no suggestions,
 * so its Browse list is open from the start. Only the menu that Edit opened has a way back; an
 * upgrade must be chosen.
 */
export function UpgradePanel({
  menu,
  active = true,
  current,
  suggested,
  tanks,
  favorites,
  onFavorite,
  onSelect,
  onEdit,
  onBack,
}: {
  menu: UpgradeMenu;
  active?: boolean;
  current: TankDesign;
  /** The tanks the world suggests for this upgrade; empty for the Edit menu. */
  suggested: readonly TankDesign[];
  /** Every tank the player can use now. */
  tanks: readonly UsableTank[];
  /** The ids of the favorite tanks. */
  favorites: readonly string[];
  onFavorite: (tank: TankDesign) => void;
  onSelect: (tank: TankDesign) => void;
  onEdit: (tank: TankDesign) => void;
  onBack?: () => void;
}) {
  // The Edit menu has no suggestions: its list is the whole screen, between the header and the foot.
  const whole = suggested.length === 0;
  const [browsing, setBrowsing] = useState(whole),
    [ready, setReady] = useState(menu.motion.bottomHandlersAttached);
  useSyncExternalStore(menu.subscribe, menu.snapshot, menu.snapshot);
  const foreground = useRef<HTMLDivElement>(null),
    browseButton = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null),
    opened = useRef(false);
  // The menu's clock fades the screen out as it closes and says when its controls take presses
  // (a moment after it opens, so a press meant for the game does not pick a tank).
  useLayoutEffect(
    () =>
      menu.observe(() => {
        const layer = foreground.current;
        if (!layer) return;
        layer.style.opacity = String(menu.motion.foregroundAlpha);
        layer.dataset.upgradeAlpha = String(menu.motion.foregroundAlpha);
        layer.dataset.upgradeCounter = String(menu.motion.counter);
        if (menu.motion.bottomHandlersAttached) setReady(true);
      }),
    [menu],
  );
  const input = ready && menu.motion.cardInputEnabled;
  // The list takes the keyboard when it opens; closing it gives the Browse button back its focus.
  useEffect(() => {
    if (browsing) panel.current?.focus({ preventScroll: true });
    else if (opened.current) browseButton.current?.focus({ preventScroll: true });
    opened.current = true;
  }, [browsing]);
  const tierOf = useMemo(() => new Map(tanks.map((u) => [u.tank.id, u.tier])), [tanks]),
    favoriteSet = useMemo(() => new Set(favorites), [favorites]),
    chips = useMemo(() => favoriteTanksOf(tanks, favorites), [tanks, favorites]);
  const toggle = (tank: TankDesign) => {
    if (input) onFavorite(tank);
  };
  const pick = (tank: TankDesign) => {
    if (input) onSelect(tank);
  };
  // Escape closes the list first, when the list is a panel over the main screen.
  const closeKey =
    browsing && !whole
      ? () => setBrowsing(false)
      : onBack && menu.motion.cardInputEnabled
        ? onBack
        : undefined;
  const browse = (
    <Browse
      panelRef={panel}
      tanks={tanks}
      current={current}
      favorites={favoriteSet}
      input={input}
      onFavorite={toggle}
      onSelect={pick}
      onEdit={(tank) => input && onEdit(tank)}
      onClose={whole ? undefined : () => setBrowsing(false)}
    />
  );
  return (
    <Dialog
      title="Upgrade your tank"
      className="stage-dialog upgrade-screen"
      active={active}
      scrimClassName={active ? '' : 'upgrade-retained-child'}
      onClose={closeKey}
    >
      <div ref={foreground} className="upgrade-foreground" data-upgrade-ready={input}>
        <div className="upgrade-main" inert={browsing && !whole}>
          <header className="upgrade-top">
            <h2 className="bubble-lettering">Upgrade Your Tank</h2>
            <button
              type="button"
              className="upgrade-current"
              aria-label="Edit Your Current Tank"
              disabled={!input}
              onClick={() => input && onEdit(current)}
            >
              Edit Your Current Tank
            </button>
          </header>
          {whole ? browse : null}
          {!whole ? (
            <section className="upgrade-suggested" aria-label="Suggested for you">
              <p className="upgrade-heading">
                <b>Suggested for you</b> <small>Choose or modify a premade tank</small>
              </p>
              <div className="upgrade-cards">
                {suggested.map((tank) => (
                  <article key={tank.id} className="upgrade-card" data-tank={tank.id}>
                    <button
                      type="button"
                      className="upgrade-pick"
                      aria-label={`Choose ${tank.name}`}
                      disabled={!input}
                      onClick={() => pick(tank)}
                    >
                      <span className="upgrade-card-head">
                        <b>{tank.name}</b>
                        <small>by {tank.author}</small>
                      </span>
                      <span className="upgrade-art">
                        <TankPreview tank={tank} size={72} />
                      </span>
                      <WeaponLines tank={tank} className="upgrade-info" />
                    </button>
                    <span className="upgrade-tier">
                      Tier: {tierOf.get(tank.id) ?? tank.classId}
                    </span>
                    <Star
                      tank={tank}
                      on={favoriteSet.has(tank.id)}
                      disabled={!input}
                      onToggle={toggle}
                    />
                    <button
                      type="button"
                      className="upgrade-edit"
                      aria-label={`Edit ${tank.name}`}
                      disabled={!input}
                      onClick={() => input && onEdit(tank)}
                    >
                      Edit
                    </button>
                  </article>
                ))}
              </div>
            </section>
          ) : null}
          {!whole && chips.length ? (
            <div className="upgrade-favorites" role="group" aria-label="Your favorites">
              <span className="upgrade-label">
                <span aria-hidden="true">★</span> Your favorites
              </span>
              {chips.slice(0, FAVORITE_CHIPS).map((tank) => (
                <button
                  key={tank.id}
                  type="button"
                  className="upgrade-chip"
                  aria-label={`Choose favorite ${tank.name}`}
                  disabled={!input}
                  onClick={() => pick(tank)}
                >
                  <TankPreview tank={tank} size={24} />
                  {tank.name}
                </button>
              ))}
              {chips.length > FAVORITE_CHIPS ? (
                <span className="upgrade-label">
                  +{chips.length - FAVORITE_CHIPS} more in Browse
                </span>
              ) : null}
            </div>
          ) : null}
          {!whole ? (
            <button
              ref={browseButton}
              type="button"
              className="upgrade-browse"
              disabled={!input}
              onClick={() => setBrowsing(true)}
            >
              <Icon name="library" size={16} />
              Browse and search all {tanks.length} tanks
            </button>
          ) : null}
          <footer className="upgrade-foot">
            <span className="upgrade-soon">
              <i>SOON</i> Workshop tanks
            </span>
            {onBack && menu.motion.cardInputEnabled ? (
              <button
                type="button"
                className="game-button upgrade-back"
                aria-label="Back"
                onClick={onBack}
              >
                BACK
              </button>
            ) : null}
          </footer>
        </div>
        {!whole && browsing ? browse : null}
      </div>
    </Dialog>
  );
}

/** The panel with every tank the player can use, in groups by tier. */
function Browse({
  panelRef,
  tanks,
  current,
  favorites,
  input,
  onFavorite,
  onSelect,
  onEdit,
  onClose,
}: {
  panelRef: React.RefObject<HTMLElement | null>;
  tanks: readonly UsableTank[];
  current: TankDesign;
  favorites: ReadonlySet<string>;
  input: boolean;
  onFavorite: (tank: TankDesign) => void;
  onSelect: (tank: TankDesign) => void;
  onEdit: (tank: TankDesign) => void;
  /** Absent when the list is the whole screen (the Edit menu). */
  onClose?: () => void;
}) {
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState<BrowseFilter>('all');
  // Searching or filtering shows every match, all tiers open; without either the list is the
  // whole set in groups, and the player's own tier is open to begin with.
  const searching = query.trim() !== '' || filter !== 'all';
  const shown = useMemo(
    () => (searching ? filterTanks(tanks, filter, query, favorites) : tanks),
    [searching, tanks, filter, query, favorites],
  );
  const groups = useMemo(() => groupByTier(shown), [shown]);
  const [open, setOpen] = useState<ReadonlySet<number>>(
    () =>
      new Set([groupByTier(tanks).some((g) => g.tier === current.classId) ? current.classId : 0]),
  );
  // While searching the tiers stay open: the headers do nothing, so they cannot change which tiers
  // are open once the search is cleared.
  const flip = (tier: number) =>
    searching ||
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(tier)) next.add(tier);
      return next;
    });
  // A list that drops the row that had the focus (a favorite unmarked under the Favorites filter)
  // would leave the focus on the page, where Escape no longer reaches the dialog: the panel takes
  // it back.
  useEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body) panelRef.current?.focus({ preventScroll: true });
  }, [shown, panelRef]);
  return (
    <>
      {onClose ? <div className="upgrade-scrim" aria-hidden="true" onClick={onClose} /> : null}
      <section
        ref={panelRef}
        tabIndex={-1}
        className="upgrade-panel"
        aria-label="All tanks"
        data-whole={!onClose}
        // Over the main screen the list is where focus starts, and Shift+Tab from it wraps round.
        data-tab-start={onClose ? '' : undefined}
        // Escape clears a search before it closes anything, wherever in the panel the focus is.
        onKeyDown={(e) => {
          if (e.key === 'Escape' && query) {
            e.preventDefault();
            e.stopPropagation();
            setQuery('');
          }
        }}
      >
        <div className="upgrade-panel-head">
          <h3 className="bubble-lettering">All tanks</h3>
          <small>
            {searching
              ? `${shown.length} of ${tanks.length} tanks`
              : `${tanks.length} you can change into`}
          </small>
          {onClose ? (
            <button
              type="button"
              className="icon-button"
              aria-label="Close the list"
              onClick={onClose}
            >
              <Icon name="close" size={18} />
            </button>
          ) : null}
        </div>
        <div className="upgrade-search">
          <input
            type="search"
            aria-label="Search tanks"
            placeholder="Search tanks"
            value={query}
            autoComplete="off"
            onChange={(e) => setQuery(e.target.value)}
          />
          <div role="group" aria-label="Show" className="upgrade-filters">
            {BROWSE_FILTERS.map((entry) => (
              <button
                key={entry.filter}
                type="button"
                className="upgrade-filter"
                aria-pressed={filter === entry.filter}
                onClick={() => setFilter(entry.filter)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>
        <div className="upgrade-list">
          {searching && !groups.length ? (
            <p className="upgrade-empty" role="status">
              No tank matches.
            </p>
          ) : null}
          {groups.map((group) => (
            <Group
              key={group.tier}
              group={group}
              mine={group.tier === current.classId}
              open={searching || open.has(group.tier)}
              locked={searching}
              favorites={favorites}
              input={input}
              onFlip={flip}
              onFavorite={onFavorite}
              onSelect={onSelect}
              onEdit={onEdit}
            />
          ))}
        </div>
      </section>
    </>
  );
}

function Group({
  group,
  mine,
  open,
  locked,
  favorites,
  input,
  onFlip,
  onFavorite,
  onSelect,
  onEdit,
}: {
  group: TierGroup;
  mine: boolean;
  open: boolean;
  /** Open for good while a search or filter shows every match. */
  locked: boolean;
  favorites: ReadonlySet<string>;
  input: boolean;
  onFlip: (tier: number) => void;
  onFavorite: (tank: TankDesign) => void;
  onSelect: (tank: TankDesign) => void;
  onEdit: (tank: TankDesign) => void;
}) {
  return (
    <section className="upgrade-group" aria-label={`Tier ${group.tier}`}>
      <button
        type="button"
        className="upgrade-group-head"
        aria-expanded={open}
        aria-disabled={locked || undefined}
        onClick={() => onFlip(group.tier)}
      >
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        Tier {group.tier}
        {mine ? <em className="upgrade-tag">Your tier</em> : null}
        <small>
          {group.tanks.length} {group.tanks.length === 1 ? 'tank' : 'tanks'}
        </small>
      </button>
      {open
        ? group.tanks.map(({ tank }) => (
            <div key={tank.id} className="upgrade-row" data-tank={tank.id}>
              <button
                type="button"
                className="upgrade-row-pick"
                aria-label={`Choose ${tank.name}`}
                disabled={!input}
                onClick={() => onSelect(tank)}
              >
                <TankPreview tank={tank} size={36} />
                <span className="upgrade-row-name">
                  <b>{tank.name}</b>
                  <small>
                    Tier {group.tier} · {BUILTIN_TANK_IDS.has(tank.id) ? 'Built-in' : 'My tank'}
                  </small>
                </span>
                <WeaponLines tank={tank} className="upgrade-row-lines" />
              </button>
              <button
                type="button"
                className="upgrade-edit upgrade-row-edit"
                aria-label={`Edit ${tank.name}`}
                disabled={!input}
                onClick={() => onEdit(tank)}
              >
                Edit
              </button>
              <Star
                tank={tank}
                on={favorites.has(tank.id)}
                disabled={!input}
                onToggle={onFavorite}
              />
            </div>
          ))
        : null}
    </section>
  );
}
