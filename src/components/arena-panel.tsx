'use client';
import { useRef, useState, type CSSProperties } from 'react';
import { ARENA_SPAWN_DISTANCE, ARENA_TARGET_DISTANCE, arenaPlace } from '@/game/core/arena-setup';
import type { WorldCommand } from '@/game/core/commands';
import { TOUCH_BUTTON_RADIUS, TOUCH_BUTTON_REST_BOTTOM } from '@/game/core/touch-stick';
import { ENEMIES } from '@/game/data/catalog';
import { PACES, type Pace } from '@/game/services/slow-motion';
import {
  arenaEnemy,
  arenaEnemySources,
  arenaReadout,
  arenaSpawnPoint,
  heldArenaEnemies,
  type ArenaEnemySources,
} from '@/game/simulation/arena';
import type { World } from '@/game/simulation/world';
import type { ArenaShare } from '@/game/core/arena-share';
import type { TankDesign } from '@/game/core/types';
import type { WorkshopReference } from '@/game/core/workshop-reference';
import { Field, Panel, Pill, Segments, Toggle, Water } from './kit/kit';
import { SharePanel } from './share-panel';
import { TankCodeDialog } from './tank-code-dialog';

const number = (value: number) => value.toFixed(2);

/**
 * What a touch screen keeps free under the open panel, in CSS pixels from the bottom of the safe
 * area: the resting secondary-fire button and a gap over it.
 */
const ROOM_BELOW = TOUCH_BUTTON_REST_BOTTOM + TOUCH_BUTTON_RADIUS + 6;

/** The slow-motion choices, as shown and as named for assistive technology. */
const PACE_NAMES: Record<Pace, [string, string]> = {
  1: ['Off', 'Slow motion off'],
  2: ['½', 'Half speed'],
  4: ['¼', 'Quarter speed'],
  10: ['⅒', 'Tenth speed'],
};

/**
 * The test arena's readout and controls, over the HUD. All values are per step, as the rules have
 * them. `open` is how it starts: a phone starts with it folded away. `top` is where it begins, in
 * stage pixels from the view's top: under the weapon panel, which comes and goes there. While a
 * touch stick is held (`stickHeld`) an open panel is folded, and opens again when it is let go
 * (decided by the maintainer on 2026-12-04).
 */
export function ArenaPanel({
  world,
  enemies,
  subscribedEnemies = [],
  weeklyEnemies = [],
  shown = true,
  stickHeld,
  open: startsOpen,
  top,
  pace,
  onPace,
  onCommand,
  onImportTank,
  onTryTank,
  shareOf,
  onEditTank,
  onReference,
  onRestart,
}: {
  world: World;
  /** The spawn list by source, as it was made when the World began (`arenaEnemySources`). */
  enemies?: ArenaEnemySources;
  /**
   * The subscribed tanks the player chose and the weekly pack's, as the profile holds them now: a
   * followed tank of `enemies` that is in neither is no longer held, and is not offered.
   */
  subscribedEnemies?: readonly TankDesign[];
  weeklyEnemies?: readonly TankDesign[];
  /**
   * Whether the panel itself shows. While the game is paused it does not, but its windows stay,
   * so a code being typed survives a switch to another app (which pauses the game).
   */
  shown?: boolean;
  stickHeld: boolean;
  open: boolean;
  top: number;
  pace: Pace;
  onPace: (pace: Pace) => void;
  onCommand: (command: WorldCommand) => void;
  /** A tank entered from a code is copied to the library. */
  onImportTank: (tank: TankDesign) => void;
  /** A tank entered from a code is driven in the arena instead; it stays out of the library. */
  onTryTank: (tank: TankDesign) => void;
  /** What Share gives now: the arena's link for a published tank, else why it is the code. */
  shareOf: () => ArenaShare;
  /** A tank entered from a code opens in the editor as an unsaved copy; the arena is left. */
  onEditTank: (tank: TankDesign) => void;
  /** A workshop link pasted into the code window: the workshop opens on that tank's page. */
  onReference: (reference: WorkshopReference) => void;
  /** Starts the field over: a new World with the same tank and the same switches. */
  onRestart: () => void;
}) {
  const [open, setOpen] = useState(startsOpen);
  /** What shows now. A held stick folds it without changing what the player chose. */
  const unfolded = open && !stickHeld;
  const [chosenEnemy, setEnemy] = useState(ENEMIES[0].id);
  /**
   * The enemy tanks, listed after the built-in roster: the player's own, then the followed ones. A
   * followed tank the player no longer holds (an unsubscribe, or a removal the workshop reported
   * since the arena began) is not offered, though the World still knows its design.
   */
  const {
    mine: library,
    followed,
    packed,
  } = heldArenaEnemies(
    enemies ?? arenaEnemySources(world.localTanks),
    subscribedEnemies,
    weeklyEnemies,
  );
  // A choice that is no longer in the list falls back to the first built-in enemy.
  const offered = [...ENEMIES, ...library, ...followed, ...packed].some(
    (design) => design.id === chosenEnemy,
  );
  const enemy = offered ? chosenEnemy : ENEMIES[0].id;
  // What Share gives, worked out once when it is pressed (it hashes the tank's parts).
  const [sharing, setSharing] = useState<ArenaShare | null>(null),
    [entering, setEntering] = useState(false);
  const { speed, handling, turnRate, invulnerable, enemyFire, target } = arenaReadout(world);
  /** Runs a control and gives the keyboard back to the game. */
  const root = useRef<HTMLElement>(null);
  const act = (run: () => void) => {
    run();
    root.current
      ?.closest('.site-shell')
      ?.querySelector<HTMLElement>('.game-canvas')
      ?.focus({ preventScroll: true });
  };
  const rows = [
    ['Speed', number(speed)],
    ['Top speed', number(handling.topSpeed)],
    ['Acceleration', number(handling.acceleration)],
    ['Braking', number(handling.braking)],
    ['Turn rate', turnRate === null ? 'follows aim' : `${number(turnRate)}°`],
    ['Last hit', target ? String(target.last) : '–'],
    ['Damage a second', target ? String(target.perSecond) : '–'],
    ['Total damage', target ? String(target.total) : '–'],
  ];
  const panel = shown ? (
    <div className="arena-layer">
      <section
        ref={root}
        className="arena-panel"
        aria-label="Test arena"
        data-frames={world.stats.frames}
        // The stylesheet places the panel and limits its height with these.
        style={{ '--arena-top': `${top}px`, '--arena-room': `${ROOM_BELOW}px` } as CSSProperties}
      >
        <Pill
          className="arena-fold"
          aria-expanded={unfolded}
          onClick={() =>
            act(() => {
              if (!stickHeld) setOpen(!open);
            })
          }
        >
          ARENA <span aria-hidden="true">{unfolded ? '▾' : '▸'}</span>
        </Pill>
        {unfolded ? (
          <Panel className="arena-box">
            <div className="arena-body kit-scroll">
              <div>
                <dl>
                  {rows.map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                <p>Per step; damage per 50 steps.</p>
                {/* With the driven tank's readout, where it adds no height to a phone's panel. */}
                <div className="arena-actions">
                  <Pill onClick={() => act(() => setSharing(shareOf()))}>Share tank</Pill>
                  <Pill aria-label="Enter tank code" onClick={() => act(() => setEntering(true))}>
                    Enter code
                  </Pill>
                  <Pill onClick={() => act(onRestart)}>Restart</Pill>
                </div>
              </div>
              <div className="arena-controls">
                <Field>
                  <select
                    aria-label="Enemy"
                    value={enemy}
                    onChange={(event) => act(() => setEnemy(event.target.value))}
                  >
                    <optgroup label="Built in">
                      {ENEMIES.map((design) => (
                        <option key={design.id} value={design.id}>
                          {design.name}
                        </option>
                      ))}
                    </optgroup>
                    {library.length ? (
                      <optgroup label="My tanks">
                        {library.map((design) => (
                          <option key={design.id} value={design.id}>
                            {design.name}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {followed.length ? (
                      <optgroup label="Subscribed tanks">
                        {followed.map((design) => (
                          <option key={design.id} value={design.id}>
                            {design.name}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {packed.length ? (
                      <optgroup label="Weekly pack">
                        {packed.map((design) => (
                          <option key={design.id} value={design.id}>
                            {design.name}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                  </select>
                </Field>
                <Pill
                  onClick={() =>
                    act(() => {
                      const design = arenaEnemy(enemy, world.localTanks);
                      // A large design is placed nearer the middle, where it fits the field.
                      const at =
                        design &&
                        arenaSpawnPoint(design, world.player, world.field, ARENA_SPAWN_DISTANCE);
                      if (at) onCommand({ type: 'arena-spawn-enemy', id: enemy, at });
                    })
                  }
                >
                  Spawn enemy
                </Pill>
                <Pill
                  onClick={() =>
                    act(() =>
                      onCommand({
                        type: 'arena-damage-target',
                        at: target ? null : arenaPlace(world.player, ARENA_TARGET_DISTANCE),
                      }),
                    )
                  }
                >
                  {target ? 'Remove target' : 'Place target'}
                </Pill>
                <Toggle
                  label="Invulnerable"
                  on={invulnerable}
                  onChange={(on) => act(() => onCommand({ type: 'arena-invulnerable', on }))}
                />
                <Toggle
                  label="Enemy fire"
                  on={enemyFire}
                  onChange={(on) => act(() => onCommand({ type: 'arena-enemy-fire', on }))}
                />
                <div className="arena-paces">
                  <span aria-hidden="true">Slow motion</span>
                  <Segments
                    label="Slow motion"
                    options={PACES.map((value) => ({
                      value,
                      label: PACE_NAMES[value][0],
                      name: PACE_NAMES[value][1],
                    }))}
                    value={pace}
                    onChange={(value) => act(() => onPace(value))}
                  />
                </div>
              </div>
            </div>
          </Panel>
        ) : null}
      </section>
    </div>
  ) : null;
  // Beside the layer, which lets the pointer through to the field.
  return (
    <>
      <Water kind="clear">{panel}</Water>
      {sharing ? (
        <SharePanel
          tank={world.player.design}
          link={'path' in sharing ? `${location.origin}${sharing.path}` : undefined}
          reason={'reason' in sharing ? sharing.reason : undefined}
          onClose={() => setSharing(null)}
        />
      ) : null}
      {entering ? (
        <TankCodeDialog
          onImport={onImportTank}
          onTry={onTryTank}
          onEdit={onEditTank}
          onReference={onReference}
          onClose={() => setEntering(false)}
        />
      ) : null}
    </>
  );
}
