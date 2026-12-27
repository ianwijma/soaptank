'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { PoseReader } from '@/game/core/art/pose-store';
import type { Tank } from '@/game/core/types';
import { winLayout, type WinButton } from '@/game/render/win-foam';
import type { WinScreen } from '@/game/services/win-screen';
import { DimLayer, dimOpacity, SCREEN_DIM } from './dim-layer';
import { FoamLump, type LumpButton } from './foam-lump';
import './my-tank.css';
import { TankPortrait } from './tank-portrait';
import { Dialog } from './ui';
import './win-panel.css';

const BUTTONS: readonly LumpButton<WinButton>[] = [
  { id: 'continue', word: 'Continue', name: 'Continue Your Game', icon: 'play' },
  { id: 'menu', word: 'Main menu', name: 'Main Menu', icon: 'quit' },
];

/**
 * The screen after the boss (decision 312, "Trophy"): the winning tank whole in a large bubble, with
 * the buttons on the bubbles beside it. The dim comes in first, then the foam is blown, and once it can
 * be seen it takes presses: a shot fired in the last moment of the fight presses nothing.
 */
export function WinPanel({
  screen,
  tank,
  pack,
  poses,
  efficient,
  onShown,
  onPop,
}: {
  screen: WinScreen;
  tank: Tank;
  pack: AssetPack;
  poses: PoseReader;
  /** Efficiency Mode. */
  efficient: boolean;
  /** Tells when the tank is in its bubble, for the picture behind it. */
  onShown?: (shown: boolean) => void;
  /** Something of this radius (CSS pixels) burst: its sound. */
  onPop?: (radius: number) => void;
}) {
  const [raised, setRaised] = useState(screen.foregroundRaised),
    // Half there: what is pressed can be seen.
    [ready, setReady] = useState(screen.motion.alpha >= 0.5),
    dim = useRef<HTMLDivElement>(null),
    foreground = useRef<HTMLDivElement>(null),
    container = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () =>
      screen.observe(() => {
        const { motion, foregroundRaised } = screen;
        dim.current!.style.opacity = String(dimOpacity(SCREEN_DIM, motion.progressFraction));
        foreground.current!.style.opacity = String(motion.alpha);
        foreground.current!.style.zIndex = foregroundRaised ? '2' : '0';
        const data = container.current!.dataset;
        data.winAge = String(motion.age);
        data.dimProgress = String(motion.progress);
        data.contentFrame = String(motion.contentFrame);
        data.foregroundRaised = String(foregroundRaised);
        setRaised(foregroundRaised);
        setReady(motion.alpha >= 0.5);
      }),
    [screen],
  );
  useLayoutEffect(() => {
    onShown?.(raised);
    return () => onShown?.(false);
  }, [raised, onShown]);
  return (
    <Dialog
      title="You've Proven Yourself The Greatest!"
      className="stage-dialog win-screen"
      // The live game view stays visible behind this layer; the dim covers the whole window.
      behind={<DimLayer ref={dim} dim={SCREEN_DIM} progress={screen.motion.progressFraction} />}
    >
      <div ref={container}>
        <div ref={foreground} className="win-foreground" style={{ opacity: 0 }}>
          <FoamLump
            stage={screen.stage}
            shut={!ready}
            wait={!raised}
            layoutOf={winLayout}
            buttons={BUTTONS}
            className="win-foam"
            onPop={onPop}
            onAction={(action) => screen.complete(action)}
          >
            {({ words, tank: box }) => (
              <>
                <div
                  className="win-words"
                  data-beside={words.beside}
                  style={{
                    left: words.left,
                    top: words.y,
                    width: words.width,
                    fontSize: words.text,
                  }}
                >
                  {/* (The dialog has it as its name.) */}
                  <h2 aria-hidden="true" style={{ fontSize: words.heading }}>
                    You&apos;ve proven yourself the greatest!
                  </h2>
                  <p>
                    <strong>But wait! The game isn&apos;t over. It never is!</strong> Play on for as
                    long as you like and meet tanks you have never seen before.
                  </p>
                </div>
                <div
                  className="win-tank"
                  style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
                >
                  <TankPortrait
                    tank={tank}
                    pack={pack}
                    poses={poses}
                    stage={screen.stage}
                    efficient={efficient}
                  />
                </div>
              </>
            )}
          </FoamLump>
        </div>
      </div>
    </Dialog>
  );
}
