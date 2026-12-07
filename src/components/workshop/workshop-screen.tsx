'use client';
import { useMemo } from 'react';
import { BROWSE_PLACE, workshopPlaceOf, type WorkshopPlace } from '@/game/core/workshop-address';
import { BubbleText, Icon } from '../ui';
import '../editor/editor.css';
import { BrowsePage } from './browse-page';
import { PacksPage } from './packs-page';
import { TankPage, type TankPageHandlers } from './tank-page';
import { WorkshopNotice } from './workshop-notice';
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
}: {
  tail: string | null;
  onPlace: (place: WorkshopPlace) => void;
  onBack: () => void;
  backLabel?: string;
  /** What the tank page does with a tank besides showing it: subscribe, copy, try. */
  tankHandlers: TankPageHandlers;
}) {
  const place = useMemo(() => workshopPlaceOf(tail), [tail]);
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
          </button>
        </nav>
      </header>
      {place.page === 'browse' ? (
        <BrowsePage filters={place.filters} onPlace={onPlace} />
      ) : place.page === 'packs' ? (
        <PacksPage week={place.week} onPlace={onPlace} />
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
        <WorkshopNotice
          title="This page is coming"
          action="Back to the workshop"
          onAction={() => onPlace(BROWSE_PLACE)}
        >
          Tank and publisher pages arrive with the next parts of the workshop.
        </WorkshopNotice>
      )}
    </div>
  );
}
