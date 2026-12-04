'use client';
import { useState } from 'react';
import { ARENA_SPAWN_DISTANCE, ARENA_TARGET_DISTANCE, arenaPlace } from '@/game/core/arena-setup';
import type { WorldCommand } from '@/game/core/commands';
import { ENEMIES } from '@/game/data/catalog';
import { arenaReadout } from '@/game/simulation/arena';
import type { World } from '@/game/simulation/world';

const number = (value: number) => value.toFixed(2);

/**
 * The test arena's readout and controls, over the HUD. All values are per step, as the rules have
 * them. `open` is how it starts: a phone starts with it folded away. `top` is where it begins, in
 * stage pixels from the view's top: under the weapon panel, which comes and goes there.
 */
export function ArenaPanel({
  world,
  open: startsOpen,
  top,
  slowMotion,
  onSlowMotion,
  onCommand,
}: {
  world: World;
  open: boolean;
  top: number;
  slowMotion: boolean;
  onSlowMotion: (slow: boolean) => void;
  onCommand: (command: WorldCommand) => void;
}) {
  const [open, setOpen] = useState(startsOpen);
  const [enemy, setEnemy] = useState(ENEMIES[0].id);
  const { speed, handling, invulnerable, target } = arenaReadout(world);
  // Hulls up to class 3 follow the aim, so no turn rate applies to them (today's rule).
  const turns = world.player.design.classId > 3;
  /** Runs a control and gives the keyboard back to the game. */
  const act = (element: HTMLElement, run: () => void) => {
    run();
    element
      .closest('.site-shell')
      ?.querySelector<HTMLElement>('.game-canvas')
      ?.focus({ preventScroll: true });
  };
  const rows = [
    ['Speed', number(speed)],
    ['Top speed', number(handling.topSpeed)],
    ['Acceleration', number(handling.acceleration)],
    ['Braking', number(handling.braking)],
    ['Turn rate', turns ? `${number(handling.topSpeed * handling.turnPerSpeed)}°` : 'follows aim'],
    ['Last hit', target ? String(target.last) : '–'],
    ['Total damage', target ? String(target.total) : '–'],
  ];
  return (
    <div className="arena-layer">
      <section
        className="arena-panel"
        aria-label="Test arena"
        data-frames={world.stats.frames}
        style={{ top, maxHeight: `calc(100% - ${top + 6}px)` }}
      >
        <button
          className="arena-fold"
          aria-expanded={open}
          onClick={(event) => act(event.currentTarget, () => setOpen(!open))}
        >
          ARENA <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        </button>
        {open ? (
          <div className="arena-body">
            <div>
              <dl>
                {rows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <p>Values per step, 50 steps a second.</p>
            </div>
            <div>
              <select
                aria-label="Enemy"
                value={enemy}
                onChange={(event) => act(event.target, () => setEnemy(event.target.value))}
              >
                {ENEMIES.map((design) => (
                  <option key={design.id} value={design.id}>
                    {design.name}
                  </option>
                ))}
              </select>
              <button
                onClick={(event) =>
                  act(event.currentTarget, () =>
                    onCommand({
                      type: 'arena-spawn-enemy',
                      id: enemy,
                      at: arenaPlace(world.player, ARENA_SPAWN_DISTANCE),
                    }),
                  )
                }
              >
                Spawn enemy
              </button>
              <button
                onClick={(event) =>
                  act(event.currentTarget, () =>
                    onCommand({
                      type: 'arena-damage-target',
                      at: target ? null : arenaPlace(world.player, ARENA_TARGET_DISTANCE),
                    }),
                  )
                }
              >
                {target ? 'Remove target' : 'Place target'}
              </button>
              <button
                aria-pressed={invulnerable}
                onClick={(event) =>
                  act(event.currentTarget, () =>
                    onCommand({ type: 'arena-invulnerable', on: !invulnerable }),
                  )
                }
              >
                Invulnerable
              </button>
              <button
                aria-pressed={slowMotion}
                onClick={(event) => act(event.currentTarget, () => onSlowMotion(!slowMotion))}
              >
                Slow motion
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
