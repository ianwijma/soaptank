'use client';
import { useMemo, useState } from 'react';
import {
  BROWSE_PLACE,
  type WorkshopFilters,
  type WorkshopPlace,
} from '@/game/core/workshop-address';
import type { WorkshopCard } from '@/game/core/workshop-api';
import { countText, failureText, scopeText } from '@/game/core/workshop-browse';
import { effectiveTier, listQueryOf } from '@/game/core/workshop-list';
import {
  hideLabel,
  hideOutcomeText,
  publisherEmptyText,
  publisherLink,
  totalsText,
} from '@/game/core/workshop-publisher';
import { BubbleText } from '../ui';
import { FilterBand } from './filter-band';
import { ChangeHandleDialog } from './publisher-dialogs';
import { ShareLinkPanel } from '../share-panel';
import { WorkshopTankCard } from './tank-card';
import { useScrollToMore, useWorkshopList } from './use-workshop-list';
import { useOwnPage, useWorkshopPublisher } from './use-workshop-publisher';
import { WorkshopNotice } from './workshop-notice';

/** The eye on a card of the publisher's own page: open when the tank shows, struck when hidden. */
function EyeButton({
  card,
  hidden,
  onPress,
}: {
  card: WorkshopCard;
  hidden: boolean;
  onPress: (card: WorkshopCard) => void;
}) {
  return (
    <button
      type="button"
      className="wk-eye"
      data-testid="hide-tank"
      aria-pressed={hidden}
      aria-label={hideLabel(hidden, card.name)}
      title={hideLabel(hidden, card.name)}
      onClick={(event) => {
        event.stopPropagation();
        onPress(card);
      }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
        {hidden ? <path d="M4 20 20 4" /> : null}
      </svg>
    </button>
  );
}

/**
 * The publisher's page (mockup `publisher.png` variant A; decisions 62, 107, 108, 110, 121, 122):
 * a round emblem and the handle in bubble lettering, "N tanks · M uses in total", Share, then the
 * filters of Browse (without the search box) over the same card grid, one card per tank however
 * many versions it has. Discord avatars are not stored, so the emblem is drawn from the handle.
 *
 * On the visitor's own page each card has an eye that hides the tank from the page (it stays in
 * search and in packs; decision 110), hidden tanks show dashed, and the handle can be changed. A
 * banned account has neither (decision 86). Anyone who is not logged in (the menu's pill) sees the
 * public page. A handle changed here, or a 401 (the session ended), changes the game's own login
 * state too (`onAccountChanged`), so the menu's pill and the account dialog say what is true.
 */
export function PublisherPage({
  id,
  name,
  filters,
  onPlace,
  onAccountChanged,
}: {
  id: string;
  /** The name in the address: shown while the page loads, never trusted (decision 122). */
  name: string | null;
  filters: WorkshopFilters;
  onPlace: (place: WorkshopPlace) => void;
  /** The account's handle was changed, or its session ended: whoever shows the login asks again. */
  onAccountChanged?: () => void;
}) {
  const { load, retry, reload } = useWorkshopPublisher(id);
  const ownPage = useOwnPage(id);
  const tier = effectiveTier(filters.tier, null);
  const query = useMemo(() => listQueryOf(filters, tier, id), [filters, tier, id]);
  const { state, failure, more } = useWorkshopList(load.status === 'gone' ? null : query);
  // The list's own element is there once the publisher has answered.
  const { scroller, end } = useScrollToMore(state, more, load.status === 'ready');
  const [sharing, setSharing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [said, setSaid] = useState('');

  const open = (card: WorkshopCard) => onPlace({ page: 'tank', id: card.id, version: null });
  const back = () => onPlace(BROWSE_PLACE);

  if (load.status === 'loading')
    return (
      <p className="wk-more" role="status">
        Loading {name ?? 'the publisher'}…
      </p>
    );
  if (load.status === 'gone')
    return (
      <WorkshopNotice
        testId="publisher-gone"
        title="No such publisher"
        action="Back to the workshop"
        onAction={back}
      >
        There is no publisher with this name. A deleted account has no page: its tanks say
        &quot;deleted user&quot;.
      </WorkshopNotice>
    );
  if (load.status === 'failed')
    return (
      <WorkshopNotice
        testId="workshop-failed"
        title={failureText(load.failure).title}
        action="Try again"
        onAction={() => {
          retry();
          // The list was asked at the same time and failed with it.
          if (state.status === 'failed') more();
        }}
      >
        {failureText(load.failure).body}
      </WorkshopNotice>
    );

  const publisher = load.publisher;
  // The handle the visitor has just set shows on their own page at once.
  const handle = ownPage.own && ownPage.handle ? ownPage.handle : publisher.handle;
  const canEdit = ownPage.own && !ownPage.banned;
  const filtered = filters.tier !== null || filters.type !== null;
  const first = state.cards.length === 0;

  // Hidden tanks no list has (a hidden tank is in no list), kept to the tier and type chosen.
  const listed = new Set(state.cards.map((card) => card.id));
  const extra = ownPage.extra.filter(
    (card) =>
      !listed.has(card.id) &&
      (tier === 'all' || card.tier === tier) &&
      (filters.type === null ||
        (filters.type === 'player' && card.usableByPlayer) ||
        (filters.type === 'enemy' && card.usableAsEnemy) ||
        (filters.type === 'both' && card.usableByPlayer && card.usableAsEnemy)),
  );

  async function toggle(card: WorkshopCard) {
    const outcome = await ownPage.toggle(card);
    setSaid(hideOutcomeText(outcome));
    if (outcome.status === 'done') reload();
    if (outcome.status === 'login') onAccountChanged?.();
  }
  const card = (item: WorkshopCard) => (
    <li key={item.id}>
      <WorkshopTankCard
        card={item}
        hidden={ownPage.hidden.has(item.id)}
        onOpen={open}
        onRemixOpen={(link) => onPlace({ page: 'tank', id: link.id, version: link.version })}
        corner={
          canEdit ? (
            <EyeButton card={item} hidden={ownPage.hidden.has(item.id)} onPress={toggle} />
          ) : undefined
        }
      />
    </li>
  );

  return (
    <>
      <header className="wk-pub" data-testid="publisher-head">
        <span className="wk-emblem" aria-hidden="true">
          {[...handle][0]?.toUpperCase() ?? '?'}
        </span>
        <div className="wk-pub-who">
          <h2 className="wk-pub-handle" data-testid="publisher-handle">
            <BubbleText size={40}>{handle}</BubbleText>
          </h2>
          <p className="wk-pub-totals" data-testid="publisher-totals">
            {totalsText(publisher.totals)}
          </p>
        </div>
        <div className="wk-pub-actions">
          {canEdit ? (
            <button type="button" className="editor-pill" onClick={() => setRenaming(true)}>
              Change handle
            </button>
          ) : null}
          <button type="button" className="editor-pill" onClick={() => setSharing(true)}>
            Share
          </button>
        </div>
      </header>
      {ownPage.own ? (
        <p className="wk-pub-note" role="status" data-testid="publisher-note">
          {ownPage.banned
            ? 'This is your page. Your account is banned, so you cannot hide tanks or change your handle.'
            : said || 'This is your page. Hide a tank from it with the eye on its card.'}
        </p>
      ) : null}
      <FilterBand
        filters={filters}
        tier={tier}
        search={false}
        onFilters={(next) => onPlace({ page: 'publisher', id, name, filters: next })}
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
        ) : state.status === 'ready' && first && extra.length === 0 ? (
          <WorkshopNotice
            testId="workshop-empty"
            title={publisherEmptyText(ownPage.own, filtered).title}
          >
            {publisherEmptyText(ownPage.own, filtered).body}
          </WorkshopNotice>
        ) : (
          // The hidden tanks no list has come first, in the same grid.
          <ul className="wk-grid">
            {extra.map(card)}
            {state.cards.map(card)}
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
      {sharing ? (
        <ShareLinkPanel
          kind="publisher"
          dialogTitle="Share this page"
          title={handle}
          explanation={`Anyone with this link sees ${handle}'s tanks.`}
          link={publisherLink(location.origin, id, null)}
          onClose={() => setSharing(false)}
        />
      ) : null}
      {renaming ? (
        <ChangeHandleDialog
          current={handle}
          onChanged={(next) => {
            ownPage.handleChanged(next);
            reload();
            onAccountChanged?.();
          }}
          onClose={() => setRenaming(false)}
        />
      ) : null}
    </>
  );
}
