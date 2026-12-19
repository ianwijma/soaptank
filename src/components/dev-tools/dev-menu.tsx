'use client';
import { useState } from 'react';
import type { WorldCommand } from '@/game/core/commands';
import { PACES, type Pace } from '@/game/services/slow-motion';
import type { World } from '@/game/simulation/world';

const PACE_NAMES: Record<Pace, string> = { 1: 'Off', 2: '1/2', 4: '1/4', 10: '1/10' };

/** Label, column step and row step; columns grow eastward, rows southward. */
const DIRECTIONS = [
  ['N', 0, -1],
  ['E', 1, 0],
  ['S', 0, 1],
  ['W', -1, 0],
] as const;

/** The developer menu: cheats as `dev-*` commands. Non-modal; the game keeps running. */
export function DevMenu({
  world,
  onCommand,
  pace,
  onPace,
}: {
  world: World;
  /** Issues the command and answers whether the world accepted it. */
  onCommand: (command: WorldCommand) => boolean;
  pace: Pace;
  onPace: (pace: Pace) => void;
}) {
  const [, redraw] = useState(0);
  const [depth, setDepth] = useState('1');
  const [visited, setVisited] = useState('');
  const [count, setCount] = useState('5');
  const [copied, setCopied] = useState(false);
  const run = (command: WorldCommand) => {
    onCommand(command);
    redraw((n) => n + 1);
  };
  const action = (label: string, command: WorldCommand) => (
    <button type="button" className="dev-button" onClick={() => run(command)}>
      {label}
    </button>
  );
  const toggle = (
    label: string,
    on: boolean,
    type: 'dev-invisible' | 'dev-invulnerable' | 'dev-enemy-fire' | 'dev-unlock-all',
  ) => (
    <button
      type="button"
      className="dev-button"
      aria-pressed={on}
      onClick={() => run({ type, on: !on })}
    >
      {label}: {on ? 'on' : 'off'}
    </button>
  );
  const quarter = Math.round(world.growthLength / 4);
  const copyState = () => {
    const cheats = [...world.cheatsUsed].join(', ') || 'none';
    const text = `level ${world.progression.level}, depth ${world.mapPosition.col}, cheats used: ${cheats}`;
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <div className="dev-menu" role="dialog" aria-label="Developer menu">
      <h3 className="dev-title">Developer</h3>
      <section>
        <h4>Player</h4>
        <div className="dev-row">
          {toggle('Invisible', world.devInvisible, 'dev-invisible')}
          {toggle('Invulnerable', world.invulnerable, 'dev-invulnerable')}
          {action('Heal', { type: 'dev-heal' })}
          {action('Kill self', { type: 'dev-kill-self' })}
        </div>
      </section>
      <section>
        <h4>Progress</h4>
        <div className="dev-row">
          {action('XP +25%', { type: 'dev-growth', amount: quarter })}
          {action('XP -25%', { type: 'dev-growth', amount: -quarter })}
          {action('Rank up', { type: 'dev-rank-up' })}
          {toggle('Unlock all', world.devUnlockAll, 'dev-unlock-all')}
        </div>
      </section>
      <section>
        <h4>World</h4>
        <div className="dev-row" role="group" aria-label="Teleport to bubble">
          <label>
            Teleport{' '}
            <input
              className="dev-input"
              type="number"
              min={1}
              max={99}
              value={depth}
              onChange={(event) => setDepth(event.target.value)}
            />
          </label>
          {DIRECTIONS.map(([label, dCol, dRow]) => (
            <button
              key={label}
              type="button"
              className="dev-button"
              aria-label={`Teleport ${label}`}
              onClick={(event) => {
                const distance = Math.min(99, Math.max(1, Math.trunc(Number(depth)) || 1));
                run({
                  type: 'dev-teleport',
                  col: world.mapPosition.col + dCol * distance,
                  row: world.mapPosition.row + dRow * distance,
                });
                event.currentTarget.blur();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="dev-row">
          <select
            className="dev-input"
            aria-label="Visited field"
            value={visited}
            onChange={(event) => setVisited(event.target.value)}
          >
            <option value="">Visited field</option>
            {[...world.fields.keys()].map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="dev-button"
            disabled={!visited}
            onClick={(event) => {
              const [col, row] = visited.split(',').map(Number);
              run({ type: 'dev-teleport', col, row });
              event.currentTarget.blur();
            }}
          >
            Go
          </button>
        </div>
        <div className="dev-row">
          {action('Pull bubbles', { type: 'dev-pull-bubbles' })}
          {action('Clear field', { type: 'dev-clear-field' })}
        </div>
        <div className="dev-row">
          <label>
            Enemies{' '}
            <input
              className="dev-input"
              type="number"
              min={1}
              max={20}
              value={count}
              onChange={(event) => setCount(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="dev-button"
            onClick={(event) => {
              run({ type: 'dev-spawn-enemy', count: Number(count) });
              event.currentTarget.blur();
            }}
          >
            Spawn
          </button>
        </div>
        <div className="dev-row">{toggle('Enemy fire', world.enemyFire, 'dev-enemy-fire')}</div>
        <div className="dev-row" role="group" aria-label="Slow motion">
          <span>Slow motion</span>
          {PACES.map((p) => (
            <button
              key={p}
              type="button"
              className="dev-button"
              aria-pressed={pace === p}
              onClick={() => onPace(p)}
            >
              {PACE_NAMES[p]}
            </button>
          ))}
        </div>
        <div className="dev-row">
          <button type="button" className="dev-button" onClick={copyState}>
            {copied ? 'Copied' : 'Copy state'}
          </button>
        </div>
      </section>
    </div>
  );
}
