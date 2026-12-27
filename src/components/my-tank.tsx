'use client';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { PoseReader } from '@/game/core/art/pose-store';
import { tankFacts, type TankWeapons } from '@/game/core/tank-info';
import type { Tank } from '@/game/core/types';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { Panel, Pill, Water } from './kit/kit';
import './settings-screen.css';
import './my-tank.css';
import { TankPortrait } from './tank-portrait';
import { DialogBody, Icon } from './ui';

const Weapons = ({ name, list }: { name: string; list: TankWeapons }) => (
  <section className="my-tank-weapons">
    <h4>{name}</h4>
    {list.length ? (
      <ul>
        {list.map(({ type, count, name }) => (
          <li key={type}>
            <span>{count}</span> {name}
          </li>
        ))}
      </ul>
    ) : (
      <p>None</p>
    )}
  </section>
);

/**
 * The tank of the run, over the pause screen (decision 310, "Shelf"): the whole tank in the room the
 * window has, and all there is to read on one shelf under it. It fills the window in CSS pixels, like
 * the settings; the pause screen (`PausePanel`) is its dialog, and fades it.
 */
export function MyTank({
  tank,
  pack,
  poses,
  stage,
  efficient,
  open,
  onClose,
}: {
  tank: Tank;
  pack: AssetPack;
  poses: PoseReader;
  stage: StageRuntime;
  efficient: boolean;
  /** It takes presses; else it is on its way out. */
  open: boolean;
  onClose: () => void;
}) {
  const { tier, speed, armor, primary, secondary, passive } = tankFacts(tank.design);
  return (
    <Water kind="clear">
      <div className="my-tank" inert={!open}>
        <header className="settings-top">
          <Pill data-round aria-label="BACK" onClick={onClose}>
            <Icon name="back" size={20} />
          </Pill>
          <span className="settings-name" aria-hidden="true">
            MY TANK
          </span>
        </header>
        <TankPortrait tank={tank} pack={pack} poses={poses} stage={stage} efficient={efficient} />
        <Panel className="my-tank-shelf">
          {/* (The arrow keys scroll it, where it has too little room.) */}
          <DialogBody className="my-tank-facts">
            <section className="my-tank-who">
              <h3>{tank.design.name}</h3>
              <dl>
                {(
                  [
                    ['Tier', tier],
                    ['Speed', speed],
                    ['Armor', armor],
                  ] as const
                ).map(([word, value]) => (
                  <div key={word}>
                    <dt>{word}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <Weapons name="Primary" list={primary} />
            <Weapons name="Secondary" list={secondary} />
            <Weapons name="Passive" list={passive} />
          </DialogBody>
        </Panel>
      </div>
    </Water>
  );
}
