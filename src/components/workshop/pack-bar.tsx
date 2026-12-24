'use client';
import type { WorkshopPackSummary } from '@/game/core/workshop-api';
import { PACK_BAR_TITLE, newestPack, packBarFacts } from '@/game/core/workshop-packs';
import { Panel, Pill } from '../kit/kit';
import { Icon } from '../ui';
import type { Load } from './use-packs';

/**
 * The bar pinned under Browse's list that advertises this week's pack (mockup `browse.png`,
 * variant A). It reads only the list of packs, which the workshop screen holds for the tab and the
 * packs page too (`usePackList`), so it adds no call of its own, and it is simply not there while
 * that is loading, failed or empty, or when the newest pack holds no tank: a missing advert is no
 * error on Browse. The button opens the packs page on this week's pack, where the pack's own
 * buttons are. It comes before the list in the page (the stylesheet draws it under it), so a
 * keyboard reaches it before the cards.
 */
export function PackBar({
  list,
  onOpen,
}: {
  list: Load<WorkshopPackSummary[]>;
  onOpen: () => void;
}) {
  const newest = list.status === 'ready' ? newestPack(list.value) : null;
  const pack = newest && newest.tanks > 0 ? newest : null;
  if (!pack) return null;
  return (
    <aside className="wk-packbar" data-testid="pack-bar" aria-label="Weekly pack">
      <Panel>
        <Icon name="workshop" size={20} />
        <div className="wk-packbar-text">
          <b>{PACK_BAR_TITLE}</b>
          <small data-testid="pack-bar-facts">{packBarFacts(pack)}</small>
        </div>
        <Pill className="wk-packbar-open" onClick={onOpen}>
          See the pack
        </Pill>
      </Panel>
    </aside>
  );
}
