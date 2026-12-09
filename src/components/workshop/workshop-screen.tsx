'use client';
import { useEffect, useMemo, useState } from 'react';
import { weekToMarkSeen } from '@/game/core/pack-seen';
import type { TankDesign } from '@/game/core/types';
import { TankCodeDialog } from '../tank-code-dialog';
import { BROWSE_PLACE, workshopPlaceOf, type WorkshopPlace } from '@/game/core/workshop-address';
import type { AccountSession } from '@/game/services/account-session';
import { ownPlace } from '@/game/core/workshop-publisher';
import { AccountPill, useAccountState } from '../account-layer';
import { BubbleText, Icon } from '../ui';
import '../editor/editor.css';
import { newerWeek } from '@/game/core/pack-install';
import { BrowsePage } from './browse-page';
import type { PackHandlers } from './pack-install';
import { PacksPage } from './packs-page';
import { PublisherPage } from './publisher-page';
import { TankPage, type TankPageHandlers } from './tank-page';
import { usePackList } from './use-packs';
import './workshop.css';

const PACKS_PLACE: WorkshopPlace = { page: 'packs', week: null };

/**
 * The workshop's screen (step 9, workstream G): the one area of the frame at `/workshop`, filling
 * the window beside the stage like the new editor. `tail` is where in the area the player is (the
 * list with its filters, a tank, a publisher, the weekly packs), in the one spelling
 * `core/workshop-address.ts` gives; the frame carries it in the address, and `onPlace` is the
 * page's way to move to another place (the frame pushes it like any other change of address).
 */
export function WorkshopScreen({
  tail,
  onPlace,
  onBack,
  backLabel = 'Menu',
  tankHandlers,
  packHandlers,
  onAccountChanged,
  account,
  accountOpen = false,
  onOpenAccount,
  onPacksSeen,
  onImportTank,
  onTryTank,
  onEditTank,
}: {
  /**
   * The packs page was opened with this newest week in the list: the game puts it away as seen
   * (the main menu's "NEW" tag on the Workshop button clears).
   */
  onPacksSeen?: (week: string) => void;
  /**
   * The Enter tank code window of the header (decision 172) offers what My tanks' window does:
   * copy the pasted tank to the library, try it in the arena, or open it in the editor.
   */
  onImportTank: (tank: TankDesign) => void;
  onTryTank: (tank: TankDesign) => void;
  /**
   * "Open in editor" of the same window (plan, "Enter tank code"): the pasted tank opens as an
   * unsaved copy the device holds as a draft at once, the one path every code window uses.
   */
  onEditTank: (tank: TankDesign) => void;
  tail: string | null;
  onPlace: (place: WorkshopPlace) => void;
  onBack: () => void;
  backLabel?: string;
  /** What the tank page does with a tank besides showing it: subscribe, copy, try. */
  tankHandlers: TankPageHandlers;
  /** What the packs page does to the library: subscribe to a pack, switch, leave. */
  packHandlers: PackHandlers;
  /** The handle changed on the player's own page, or a call met 401: the login state asks again. */
  onAccountChanged?: () => void;
  /**
   * The game's login (the pill of the menu, in the header's end): logged out it opens the account
   * dialog (the login comes back to this page), logged in it leads to the player's own page.
   */
  account: AccountSession;
  accountOpen?: boolean;
  onOpenAccount: () => void;
}) {
  const place = useMemo(() => workshopPlaceOf(tail), [tail]);
  // The Enter tank code window, over any page of the workshop.
  const [entering, setEntering] = useState(false);
  const { state: accountState } = useAccountState(account);
  const own = accountState.status === 'in' ? ownPlace(accountState.account) : null;
  const openAccount = () => {
    if (!own) return onOpenAccount();
    // Already on that page: nothing to open.
    if (place.page === 'publisher' && own.page === 'publisher' && place.id === own.id) return;
    onPlace(own);
  };
  // The list of weeks is asked for on the packs page and on Browse (its pack bar), and for a player
  // with a pack installed, who is told when a newer week is out (decision 114). Anyone else makes no
  // call for it on a tank or a publisher page. One list serves the bar, the tab and the page.
  const packList = usePackList(
    place.page === 'packs' || place.page === 'browse' || packHandlers.installedWeek !== null,
  );
  const newWeek =
    packList.list.status === 'ready' &&
    newerWeek(packList.list.value, packHandlers.installedWeek) !== null;
  // Opening the packs page puts the newest week away as seen, so the menu's tag clears. It is the
  // same list the page shows, so no second call is made for it.
  const seenList = packList.list.status === 'ready' ? packList.list.value : null;
  useEffect(() => {
    if (place.page !== 'packs' || seenList === null) return;
    const week = weekToMarkSeen(seenList);
    if (week !== null) onPacksSeen?.(week);
  }, [place.page, seenList, onPacksSeen]);
  return (
    <div className="workshop-screen" data-testid="workshop-screen" data-place={place.page}>
      <header className="wk-top">
        <button type="button" className="editor-pill" onClick={onBack}>
          <Icon name="back" size={20} />
          {backLabel}
        </button>
        <h1 className="wk-title">
          <BubbleText size={30}>Workshop</BubbleText>
        </h1>
        <nav className="wk-tabs" aria-label="Workshop">
          <button
            type="button"
            className="editor-chip wk-tab"
            aria-pressed={place.page === 'browse'}
            onClick={() => onPlace(BROWSE_PLACE)}
          >
            Browse
          </button>
          <button
            type="button"
            className="editor-chip wk-tab"
            aria-pressed={place.page === 'packs'}
            onClick={() => onPlace(PACKS_PLACE)}
          >
            Weekly pack
            {newWeek ? <span className="wk-pill wk-pill-new">New</span> : null}
          </button>
        </nav>
        <button
          type="button"
          className="editor-pill wk-code"
          aria-label="Enter tank code"
          onClick={() => setEntering(true)}
        >
          <Icon name="code" size={20} />
          <span className="wk-code-label">Enter tank code</span>
        </button>
        <AccountPill
          session={account}
          onOpen={openAccount}
          covered={accountOpen}
          placement="header"
          opensPage={own !== null}
        />
      </header>
      {place.page === 'browse' ? (
        <BrowsePage filters={place.filters} onPlace={onPlace} packs={packList.list} />
      ) : place.page === 'packs' ? (
        <PacksPage
          week={place.week}
          onPlace={onPlace}
          packList={packList}
          handlers={packHandlers}
        />
      ) : place.page === 'tank' ? (
        <TankPage
          // Another tank or version is another page: nothing of the last one stays.
          key={`${place.id}/${place.version}`}
          id={place.id}
          version={place.version}
          handlers={tankHandlers}
          onPlace={onPlace}
        />
      ) : (
        <PublisherPage
          // Another publisher is another page: nothing of the last one stays.
          key={place.id}
          id={place.id}
          name={place.name}
          filters={place.filters}
          onPlace={onPlace}
          onAccountChanged={onAccountChanged}
        />
      )}
      {entering ? (
        <TankCodeDialog
          onImport={onImportTank}
          onTry={onTryTank}
          onEdit={onEditTank}
          // A pasted workshop link opens that tank's page here, in the workshop the player is in.
          onReference={(reference) =>
            onPlace({ page: 'tank', id: reference.id, version: reference.version ?? null })
          }
          onClose={() => setEntering(false)}
        />
      ) : null}
    </div>
  );
}
