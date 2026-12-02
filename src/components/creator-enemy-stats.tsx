'use client';
import { useState } from 'react';
import { CREATOR_PALETTE } from '@/game/core/creator-palette';
import { CreatorPrimitives } from './creator-controls';
import { CreatorText } from './creator-text';

export function CreatorStatsTab({
  basic = false,
  onClick,
}: {
  basic?: boolean;
  onClick: () => void;
}) {
  const [state, setState] = useState<'up' | 'over' | 'down'>('up'),
    p = CREATOR_PALETTE.advanced,
    b = basic ? p.basicTab : p.tab,
    r = b.bounds;
  return (
    <button
      className="creator-stats-switch"
      aria-label={basic ? 'Tank statistics' : 'Enemy Info'}
      style={{
        left: p.origin.tx / 20 + b.matrix.tx / 20 + r.x,
        top: p.origin.ty / 20 + b.matrix.ty / 20 + r.y,
        width: r.width,
        height: r.height,
      }}
      onClick={onClick}
      onPointerEnter={() => setState('over')}
      onPointerLeave={() => setState('up')}
      onPointerDown={(e) => {
        if (e.button === 0) setState('down');
      }}
      onPointerUp={(e) => {
        if (e.button === 0) setState('over');
      }}
      onPointerCancel={() => setState('up')}
      onFocus={() => setState('over')}
      onBlur={() => setState('up')}
    >
      <svg
        aria-hidden="true"
        width={r.width}
        height={r.height}
        viewBox={`${r.x} ${r.y} ${r.width} ${r.height}`}
      >
        <CreatorPrimitives pieces={b.art[state === 'up' ? 0 : state === 'over' ? 1 : 2]} />
      </svg>
    </button>
  );
}

/** The "/" before each slider's maximum, which the plain numbers no longer have. */
const MAXIMUM_SLASH_ART = 927;
const VALUES = [
  { key: 'life', label: 'Enemy life', field: 'LifeCurrent_txt' },
  { key: 'reward', label: 'Enemy reward', field: 'BubblesReturnedCurrent_txt' },
  { key: 'speed', label: 'Enemy speed', field: 'SpeedCurrent_txt' },
] as const;

/**
 * The enemy tank's calculated life, reward and speed as plain numbers, where the sliders were.
 * Nothing here can be typed or dragged: the numbers come from the parts (`tankStats`).
 */
export function CreatorEnemyStats({
  values,
  open,
  onOpen,
}: {
  values: { life: number; reward: number; speed: number };
  open: boolean;
  onOpen: () => void;
}) {
  const p = CREATOR_PALETTE.advanced;
  if (!open) return <CreatorStatsTab onClick={onOpen} />;
  return (
    <section
      className="creator-enemy-stats"
      aria-label="Enemy statistics"
      style={{ left: p.origin.tx / 20, top: p.origin.ty / 20 }}
    >
      <svg className="creator-stat-background" aria-hidden="true" width={154} height={161}>
        <CreatorPrimitives pieces={p.static.filter((leaf) => leaf.id !== MAXIMUM_SLASH_ART)} />
      </svg>
      {VALUES.map(({ key, label, field }) => (
        <output key={key} aria-label={label} aria-live="off" className="creator-stat-value">
          <CreatorText field={p.fields.find((f) => f.name === field)!} text={String(values[key])} />
        </output>
      ))}
    </section>
  );
}
