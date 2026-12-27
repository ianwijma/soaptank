'use client';
import {
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { PoseReader } from '@/game/core/art/pose-store';
import type { Tank } from '@/game/core/types';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { PauseMotion } from '@/game/core/pause-motion';
import type { PauseAction } from '@/game/render/pause-foam';
import { Dialog } from './ui';
import { PauseFoam } from './pause-foam';
import { MyTank } from './my-tank';
import { DimLayer, dimOpacity, SCREEN_DIM } from './dim-layer';

export interface PauseControls {
  /**
   * Resumes, if the pause menu itself is in front. With the settings or "My tank" over it, nothing:
   * the gamepad drives no other menu.
   */
  closeByPad: () => void;
  /** For the pause key, pressed in the settings: resumes without showing this menu again. */
  resumeFromSettings: () => void;
}

/** The pause menu (`PauseFoam`) and "My tank" over it, which share the alpha and the stage clock. */
export function PausePanel({
  pack,
  poses,
  tank,
  stage,
  closeKey,
  onResume,
  onSettings,
  onMenu,
  covered = false,
  efficient,
  controls,
  onInfoChange,
  onFeedback,
  onPop,
  away = false,
}: {
  /** Opens the Feedback dialog over this menu. Without it there is no Feedback button. */
  onFeedback?: () => void;
  /** A bubble of this radius (CSS pixels) burst: its sound. */
  onPop?: (radius: number) => void;
  /** Another dialog (Feedback) is over this menu: it takes no keys or presses, and stays paused. */
  away?: boolean;
  /** Tells when "My tank" is up, for the picture behind it. */
  onInfoChange?: (open: boolean) => void;
  /** For the gamepad, whose pause button closes this menu. */
  controls?: Ref<PauseControls>;
  pack: AssetPack;
  poses: PoseReader;
  tank: Tank;
  stage: StageRuntime;
  closeKey: string;
  onResume: () => void;
  onSettings: () => void;
  onMenu: () => void;
  /** The settings (`SettingsScreen`) are over it: only the dimmed game shows behind them. */
  covered?: boolean;
  /** Efficiency Mode. */
  efficient: boolean;
}) {
  const [motion] = useState(() => new PauseMotion());
  const [info, setInfo] = useState<'closed' | 'open' | 'closing'>('closed');
  const [closing, setClosing] = useState(false);
  /** It goes from under the settings: nothing of it is to be seen on the way out either. */
  const [bare, setBare] = useState(false);
  const layer = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const mine = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const resumeRef = useRef(onResume);
  const resumeSent = useRef(false);
  useLayoutEffect(() => {
    resumeRef.current = onResume;
  }, [onResume]);
  useLayoutEffect(() => {
    if (!closing) motion.phase = covered ? 'covered' : info === 'open' ? 'info' : 'menu';
  }, [covered, closing, info, motion]);
  useLayoutEffect(() => {
    if (!covered) (layer.current?.closest('[role="dialog"]') as HTMLElement | null)?.focus();
  }, [covered]);
  useLayoutEffect(() => {
    // (Not on the way out: the tank and the HUD come back as the game lights up.)
    onInfoChange?.(info === 'open' && !closing);
    return () => onInfoChange?.(false);
  }, [info, closing, onInfoChange]);
  useLayoutEffect(() => {
    if (info !== 'closed')
      (layer.current?.closest('[role="dialog"]') as HTMLElement | null)?.focus();
  }, [info]);
  const hidden = covered || bare;
  useLayoutEffect(
    () =>
      stage.subscribe({
        beforeStep: () => motion.advance(),
        draw: () => {
          const shown = Math.max(0, motion.menuAlpha);
          if (layer.current) {
            layer.current.style.opacity = String(motion.layerAlpha);
            layer.current.dataset.pauseAlpha = String(motion.layerAlpha);
            layer.current.dataset.pauseAge = String(motion.age);
            layer.current.dataset.pausePhase = motion.phase;
          }
          if (menu.current)
            menu.current.style.opacity = String(shown * Math.min(1, motion.layerAlpha));
          if (mine.current)
            mine.current.style.opacity = String(hidden ? 0 : Math.max(0, motion.infoAlpha));
          if (info === 'closing' && motion.infoAlpha <= 0) setInfo('closed');
          if (dim.current) {
            dim.current.style.opacity = String(dimOpacity(SCREEN_DIM, motion.progressFraction));
            dim.current.dataset.dimProgress = String(motion.progress);
          }
          if (motion.finished && !resumeSent.current) {
            resumeSent.current = true;
            resumeRef.current();
          }
        },
      }),
    [motion, stage, hidden, info],
  );
  const resume = useCallback(() => {
    motion.phase = 'closing';
    setClosing(true);
  }, [motion]);
  const close = () => {
    if (closing) return;
    if (info === 'open') {
      motion.phase = 'menu';
      setInfo('closing');
    } else resume();
  };
  useImperativeHandle(
    controls,
    () => ({
      closeByPad: () => {
        if (!covered && !away && info === 'closed') resume();
      },
      resumeFromSettings: () => {
        setBare(true);
        resume();
      },
    }),
    [covered, away, info, resume],
  );
  const act = (action: PauseAction) => {
    if (action === 'resume') close();
    else if (action === 'info') {
      motion.phase = 'info';
      setInfo('open');
    } else if (action === 'settings') onSettings();
    else if (action === 'feedback') onFeedback?.();
    else onMenu();
  };
  return (
    <Dialog
      title={info === 'open' ? 'My tank' : 'Paused'}
      className="stage-dialog pause-screen"
      closeKey={closeKey || undefined}
      onClose={close}
      onShortcutClose={resume}
      active={!away && !covered}
      scrimClassName="pause-scrim"
      // The live game view stays visible behind this layer; it dims in and out with the pause. The
      // dim sits on the scrim, which covers the whole window.
      behind={<DimLayer ref={dim} dim={SCREEN_DIM} progress={motion.progressFraction} />}
    >
      <div
        ref={menu}
        className="pause-menu"
        style={{ opacity: Math.max(0, motion.menuAlpha) * Math.min(1, motion.layerAlpha) }}
      >
        <PauseFoam
          stage={stage}
          shut={covered || info === 'open' || closing}
          feedback={!!onFeedback}
          onPop={onPop}
          onAction={act}
        />
      </div>
      <div
        ref={layer}
        className="pause-info"
        inert={closing}
        style={{ opacity: motion.layerAlpha }}
        data-pause-alpha={motion.layerAlpha}
        data-pause-age={motion.age}
        data-pause-phase={motion.phase}
      >
        {info === 'closed' ? null : (
          <div ref={mine} style={{ opacity: hidden ? 0 : Math.max(0, motion.infoAlpha) }}>
            <MyTank
              tank={tank}
              pack={pack}
              poses={poses}
              stage={stage}
              efficient={efficient}
              open={info === 'open'}
              onClose={close}
            />
          </div>
        )}
      </div>
    </Dialog>
  );
}
