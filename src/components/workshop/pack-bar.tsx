'use client';
import { PACK_BAR_TITLE, newestPack, packBarFacts } from '@/game/core/workshop-packs';
import { Icon } from '../ui';
import { usePackList } from './use-packs';

/**
 * The bar pinned under Browse's list that advertises this week's pack (mockup `browse.png`,
 * variant A). It reads only the list of packs (the same call and hook as the packs page's ribbon),
 * so it costs one small call, and it is simply not there while that is loading, failed or empty,
 * or when the newest pack holds no tank: a missing advert is no error on Browse. The button opens
 * the packs page on this week's pack, where the pack's own buttons are. It comes before the list in
 * the page (the stylesheet draws it under it), so a keyboard reaches it before the cards.
 */
export function PackBar({ onOpen }: { onOpen: () => void }) {
  const list = usePackList();
  const newest = list.status === 'ready' ? newestPack(list.value) : null;
  const pack = newest && newest.tanks > 0 ? newest : null;
  if (!pack) return null;
  return (
    <aside className="wk-packbar" data-testid="pack-bar" aria-label="Weekly pack">
      <Icon name="workshop" size={20} />
      <div className="wk-packbar-text">
        <b>{PACK_BAR_TITLE}</b>
        <small data-testid="pack-bar-facts">{packBarFacts(pack)}</small>
      </div>
      <button type="button" className="editor-pill wk-packbar-open" onClick={onOpen}>
        See the pack
      </button>
    </aside>
  );
}
