'use client';
import { useMemo } from 'react';
import { enemyPool } from '@/game/core/enemy-pool';
import {
  DEFAULT_ENEMY_SOURCES,
  LIBRARY_SOURCE,
  SOURCE_MIXES,
  SUBSCRIBED_SOURCE,
  WEEKLY_PACK_SOURCE,
  withLibrary,
  withSubscribed,
  withWeeklyPack,
  type EnemySources,
  type SourceMix,
} from '@/game/core/enemy-sources';
import { libraryEnemies } from '@/game/core/library-enemy';
import type { TankDesign } from '@/game/core/types';
import { shortDate, weekTitle } from '@/game/core/workshop-packs';
import { ENEMIES } from '@/game/data/catalog';
import { Pill, Tick, Well } from './kit/kit';
import { Dialog, DialogBody } from './ui';

const MIX_NAMES: Record<SourceMix, string> = {
  builtin: 'Built-in only',
  mixed: 'Mixed',
  community: 'Community only',
};
/** How many names the pool lists before it says how many more there are. */
const CHIPS = 8;

/**
 * The enemy sources screen (plan, workstream H; the maintainer's variant 1B): the mix and the
 * sources on the left, the tier chart of the resulting pool on the right. The choice is the
 * caller's `choice`; every change goes out through `onChange`, and nothing is kept until the
 * caller does.
 */
export function EnemySourcesScreen({
  choice,
  library,
  subscribed,
  weekly,
  weeklyWeek,
  useAvatars,
  canUseAvatars,
  onChange,
  onUseAvatars,
  onPlay,
  onClose,
}: {
  choice: EnemySources;
  /** The player's saved tanks, avatars included: the screen counts the ones that can be enemies. */
  library: readonly TankDesign[];
  /** The subscribed tanks the player chose, as designs, each at the version the player holds. */
  subscribed: readonly TankDesign[];
  /** The tanks that still carry the weekly pack's mark (decision 173), the same way. */
  weekly: readonly TankDesign[];
  /** The date of the pack the player is subscribed to, or none. */
  weeklyWeek: string | null;
  useAvatars: boolean;
  canUseAvatars: boolean;
  onChange: (choice: EnemySources) => void;
  onUseAvatars: (on: boolean) => void;
  onPlay: () => void;
  onClose: () => void;
}) {
  // The saved tanks that fight: enemy-role ones and the ones marked for both roles (decision 183),
  // worked out once and handed on: an enemy form is its own enemy form.
  const fighting = useMemo(() => libraryEnemies(library), [library]);
  const saved = fighting.length;
  const followed = subscribed.filter((tank) => !tank.avatar).length;
  const packed = weekly.filter((tank) => !tank.avatar).length;
  // Saved tanks are in the pool only while a mix that takes community tanks is chosen.
  const libraryOn =
    choice.sources.includes(LIBRARY_SOURCE) && saved > 0 && choice.mix !== 'builtin';
  // The same for the subscribed tanks (decision 151): off until the player ticks them.
  const subscribedOn =
    choice.sources.includes(SUBSCRIBED_SOURCE) && followed > 0 && choice.mix !== 'builtin';
  // The weekly pack (decision 173) is its own source: off until ticked, and only with a pack held.
  const weeklyOn =
    choice.sources.includes(WEEKLY_PACK_SOURCE) && packed > 0 && choice.mix !== 'builtin';
  /**
   * A mix with community tanks needs a source that has some: it switches the library on, or, with
   * no saved tank, the subscribed tanks, or, with none of those, the weekly pack.
   */
  const pickMix = (mix: SourceMix) => {
    const hasSource =
      (choice.sources.includes(LIBRARY_SOURCE) && saved > 0) ||
      (choice.sources.includes(SUBSCRIBED_SOURCE) && followed > 0) ||
      (choice.sources.includes(WEEKLY_PACK_SOURCE) && packed > 0);
    if (mix === 'builtin' || hasSource) return onChange({ ...choice, mix });
    const next = { ...choice, mix };
    onChange(
      saved > 0
        ? withLibrary(next, true)
        : followed > 0
          ? withSubscribed(next, true)
          : withWeeklyPack(next, true),
    );
  };
  const pool = enemyPool(choice, fighting, subscribed, weekly);
  // The share of community tanks a mixed pool would have, for the bar of the mix cards.
  const mixed = enemyPool({ mix: 'mixed', sources: choice.sources }, fighting, subscribed, weekly);
  const share = mixed.total
    ? (mixed.names.filter((n) => n.mine || n.subscribed || n.weekly).length / mixed.total) * 100
    : 0;
  const builtinOn = choice.mix !== 'community';
  return (
    <Dialog title="Enemy sources" onClose={onClose} className="sources-screen" split>
      <DialogBody className="sources-columns">
        <div className="sources-pane">
          <p className="sources-label" id="sources-mix-label">
            MIX
          </p>
          <div className="sources-mix" role="radiogroup" aria-labelledby="sources-mix-label">
            {SOURCE_MIXES.map((mix) => (
              <Pill
                as="label"
                key={mix}
                className="sources-mix-card"
                tone={choice.mix === mix ? 'sun' : 'water'}
                data-selected={choice.mix === mix}
              >
                <input
                  type="radio"
                  name="enemy-mix"
                  className="sources-input"
                  checked={choice.mix === mix}
                  // With no saved tank there is nothing to mix in or to choose alone.
                  disabled={mix !== 'builtin' && saved + followed + packed === 0}
                  onChange={() => pickMix(mix)}
                />
                <span className="sources-bar" aria-hidden="true">
                  {mix !== 'community' ? (
                    <i
                      className="sources-builtin"
                      style={{ width: mix === 'mixed' ? `${100 - share}%` : '100%' }}
                    />
                  ) : null}
                  {mix !== 'builtin' ? (
                    <i
                      className="sources-mine"
                      style={{ width: mix === 'mixed' ? `${share}%` : '100%' }}
                    />
                  ) : null}
                </span>
                {MIX_NAMES[mix]}
              </Pill>
            ))}
          </div>
          <p className="sources-label">SOURCES</p>
          <div className="sources-tiles">
            <Well as="label" className="sources-tile" data-on={builtinOn}>
              <Tick
                checked={builtinOn}
                // The built-in tanks stay on until a saved source can take their place.
                disabled={builtinOn && !libraryOn && !subscribedOn && !weeklyOn}
                onChange={(e) =>
                  onChange({ ...choice, mix: e.target.checked ? 'mixed' : 'community' })
                }
              />
              <strong>
                <i className="sources-swatch sources-builtin" />
                Built-in tanks
              </strong>
              <small>{ENEMIES.length} enemies that come with the game</small>
            </Well>
            <Well as="label" className="sources-tile" data-on={libraryOn}>
              <Tick
                checked={libraryOn}
                disabled={!saved}
                onChange={(e) => onChange(withLibrary(choice, e.target.checked))}
              />
              <strong>
                <i className="sources-swatch sources-mine" />
                My enemy tanks
              </strong>
              <small>{saved} from your library</small>
            </Well>
            <Well
              as="label"
              className="sources-tile"
              data-on={weeklyOn}
              data-testid="weekly-pack-tile"
            >
              <Tick
                checked={weeklyOn}
                disabled={!packed}
                onChange={(e) => onChange(withWeeklyPack(choice, e.target.checked))}
              />
              <strong>
                <i className="sources-swatch sources-weekly" />
                Weekly pack
              </strong>
              {weeklyWeek === null ? (
                <small>No weekly pack subscribed. Install one in the workshop.</small>
              ) : (
                <small>
                  {weekTitle(weeklyWeek)} · {shortDate(weeklyWeek)} ·{' '}
                  {packed === 0
                    ? 'no enemy tanks'
                    : `${packed} enemy tank${packed === 1 ? '' : 's'}`}
                </small>
              )}
            </Well>
            <Well as="label" className="sources-tile" data-on={subscribedOn}>
              <Tick
                checked={subscribedOn}
                disabled={!followed}
                onChange={(e) => onChange(withSubscribed(choice, e.target.checked))}
              />
              <strong>
                <i className="sources-swatch sources-subscribed" />
                Subscribed tanks
              </strong>
              <small>{followed} enemy tanks you follow</small>
            </Well>
          </div>
          <label className="sources-avatars">
            <Tick
              checked={useAvatars}
              disabled={!canUseAvatars}
              onChange={(e) => onUseAvatars(e.target.checked)}
            />{' '}
            Use saved avatars from previous game
          </label>
        </div>
        <div className="sources-pane">
          <p className="sources-label">YOUR ENEMY POOL</p>
          <Well className="sources-pool">
            <p className="sources-total" aria-live="polite">
              <strong data-testid="pool-total">{pool.total}</strong>
              <span>tanks, each equally likely where its tier fits</span>
            </p>
            <div className="sources-chart" role="group" aria-label="Tanks in the pool by tier">
              {pool.tiers.map(
                ({ tier, builtin, mine, subscribed: followedHere, weekly: packHere }) => (
                  <div className="sources-row" key={tier}>
                    <span>Tier {tier}</span>
                    <span className="sources-track" aria-hidden="true">
                      <i
                        className="sources-builtin"
                        style={{ width: `${pool.total ? (builtin / pool.total) * 100 : 0}%` }}
                      />
                      <i
                        className="sources-mine"
                        style={{ width: `${pool.total ? (mine / pool.total) * 100 : 0}%` }}
                      />
                      <i
                        className="sources-subscribed"
                        style={{ width: `${pool.total ? (followedHere / pool.total) * 100 : 0}%` }}
                      />
                      <i
                        className="sources-weekly"
                        style={{ width: `${pool.total ? (packHere / pool.total) * 100 : 0}%` }}
                      />
                    </span>
                    <span className="sources-count">
                      {builtin + mine + followedHere + packHere}
                    </span>
                  </div>
                ),
              )}
            </div>
            <p className="sources-legend">
              <span>
                <i className="sources-swatch sources-builtin" />
                Built-in
              </span>
              <span>
                <i className="sources-swatch sources-mine" />
                My tanks
              </span>
              <span>
                <i className="sources-swatch sources-subscribed" />
                Subscribed
              </span>
              <span>
                <i className="sources-swatch sources-weekly" />
                Weekly pack
              </span>
            </p>
            <ul className="sources-chips" aria-label="Tanks in the pool">
              {pool.names.slice(0, CHIPS).map((tank, index) => (
                <li
                  key={index}
                  data-mine={tank.mine}
                  data-subscribed={tank.subscribed ?? false}
                  data-weekly={tank.weekly ?? false}
                >
                  {tank.name}
                </li>
              ))}
              {pool.names.length > CHIPS ? <li>+ {pool.names.length - CHIPS} more</li> : null}
            </ul>
            <p className="sources-note">
              Normal waves use only the chosen tanks; a wave that none fits uses the one that fits
              best. Wave arenas and the Hive Mother&apos;s escorts are always built-in. The run
              keeps these choices until it ends.
            </p>
          </Well>
        </div>
      </DialogBody>
      <div className="dialog-actions">
        <Pill onClick={() => onChange({ ...DEFAULT_ENEMY_SOURCES, sources: [] })}>
          Reset to built-in only
        </Pill>
        <Pill tone="sun" onClick={onPlay}>
          PLAY <span aria-hidden="true">→</span>
        </Pill>
      </div>
    </Dialog>
  );
}
