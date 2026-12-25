'use client';
import { useMemo, useState } from 'react';
import {
  BOSS_LOCKED_TEXT,
  BUILTIN_GROUPS,
  BUILTIN_MARK,
  builtInCardOf,
  builtInsOf,
  inTier,
  type BuiltInGroup,
} from '@/game/core/library-card';
import type { TankDesign } from '@/game/core/types';
import { TierRow } from './workshop/filter-band';
import { WorkshopTankCard } from './workshop/tank-card';
import { Dialog, Icon } from './ui';
import './editor/editor.css';
import './workshop/workshop.css';
import './remix-picker.css';

const GROUP_LABEL: Record<BuiltInGroup, string> = {
  player: 'Player',
  enemy: 'Enemy',
  boss: 'Boss',
};

/** What the Remix button says where My tanks is full (the words the other add paths use). */
export const LIBRARY_FULL_TEXT = 'Your library is full. Remove a tank to make room.';

/**
 * "Remix a built-in" (decisions 69, 74, 75, 77; mockup variant C): the built-in tanks as the cards
 * of My tanks, grouped Player, Enemy and Boss and filtered by tier. Each card has one Remix button,
 * which opens a copy in the editor; nothing joins My tanks until the player saves. A boss cannot
 * be remixed yet, and nothing can be where the library is full.
 */
export function RemixPicker({
  full,
  onRemix,
  onClose,
}: {
  /** My tanks holds as many tanks as it may. */
  full: boolean;
  onRemix: (design: TankDesign) => void;
  onClose: () => void;
}) {
  const [group, setGroup] = useState<BuiltInGroup>('player');
  const [tier, setTier] = useState<number | 'all'>('all');
  const cards = useMemo(
    () =>
      Object.fromEntries(
        BUILTIN_GROUPS.map((g) => [
          g,
          builtInsOf(g).map((design) => ({ design, shown: builtInCardOf(design) })),
        ]),
      ) as Record<BuiltInGroup, { design: TankDesign; shown: ReturnType<typeof builtInCardOf> }[]>,
    [],
  );
  const visible = cards[group].filter(({ shown }) => inTier(shown, tier));
  const locked = group === 'boss' ? BOSS_LOCKED_TEXT : full ? LIBRARY_FULL_TEXT : '';
  return (
    <Dialog title="Remix a built-in" className="remix-picker" onClose={onClose} split>
      <div data-testid="remix-picker" className="remix-picker-body">
        <header className="remix-picker-head">
          <h2>REMIX A BUILT-IN</h2>
          <button type="button" className="editor-pill" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </header>
        <p className="remix-picker-lead">
          Pick a tank to open a copy in the editor. It joins My tanks only when you save.
        </p>
        <div className="remix-picker-filters">
          <span className="editor-eyebrow">Group</span>
          <div className="remix-picker-groups" role="group" aria-label="Group">
            {BUILTIN_GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                className="editor-chip"
                aria-pressed={group === g}
                onClick={() => setGroup(g)}
              >
                {GROUP_LABEL[g]} <small>{cards[g].length}</small>
              </button>
            ))}
          </div>
          <TierRow tier={tier} onTier={setTier} />
        </div>
        <div className="remix-picker-list">
          <p className="library-none" role="status">
            {visible.length === 0 ? `No ${GROUP_LABEL[group]} tank of tier ${tier}.` : ''}
          </p>
          <ul className="wk-grid">
            {visible.map(({ design, shown }) => (
              <li key={design.id}>
                <WorkshopTankCard
                  card={shown.card}
                  facts={shown.facts}
                  tank={design}
                  mark={BUILTIN_MARK}
                  remix={null}
                  className="remix-card"
                >
                  <button
                    type="button"
                    className="remix-button"
                    data-testid="remix-button"
                    disabled={locked !== ''}
                    aria-label={`Remix ${design.name}`}
                    onClick={() => onRemix(design)}
                  >
                    <Icon name={group === 'boss' ? 'lock' : 'remix'} size={14} />
                    REMIX
                  </button>
                  {locked ? <small className="remix-locked">{locked}</small> : null}
                </WorkshopTankCard>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  );
}
