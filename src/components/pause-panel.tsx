'use client';
import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { PoseReader } from '@/game/core/art/pose-store';
import type { Tank, Settings } from '@/game/core/types';
import type { SettingControl } from '@/game/core/settings-screen';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { PAUSE, PauseMotion } from '@/game/core/pause-motion';
import { BubbleText, Dialog, Icon } from './ui';
import { TankInfoPanel } from './tank-info-panel';
import { DimLayer, dimOpacity, SCREEN_DIM } from './dim-layer';
import { SettingsPanel } from './settings-panel';
import { holdHint } from '@/game/services/press-hold';
import type { RenderScaleSource } from '@/game/services/render-scale';

const buttons = [
  {
    name: 'btnPlay_mc',
    label: 'PLAY',
    caption: 'Continue Playing',
    icon: 'play',
    action: 'resume',
  },
  { name: 'btn3_mc', label: 'Main menu', caption: 'Quit Playing', icon: 'quit', action: 'menu' },
  {
    name: 'btn5_mc',
    label: 'Tank info',
    caption: 'Tank Information',
    icon: 'info',
    action: 'info',
  },
  {
    name: 'btnSettings_mc',
    label: 'Settings',
    caption: 'Settings',
    icon: 'settings',
    action: 'settings',
  },
  // Feedback (docs/feedback-plan.md, decision 3) takes the layout's spare place, right of Settings,
  // as mockup B shows it.
  {
    name: 'btnSpare_mc',
    label: 'Feedback',
    caption: 'Feedback',
    icon: 'feedback',
    action: 'feedback',
  },
] as const;

export interface PauseControls {
  /**
   * Resumes, if the pause menu itself is in front. With the settings or the tank information over
   * it, nothing: the gamepad drives no other menu.
   */
  closeByPad: () => void;
}

/** One retained button layer, shared alpha and stage clock for pause and Info. */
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
  settings,
  onSettingsChange,
  onSettingsClose,
  renderScale,
  controls,
  onInfoChange,
  onHintHeld,
  onFeedback,
  away = false,
}: {
  /** Opens the Feedback dialog over this menu. Without it there is no Feedback button. */
  onFeedback?: () => void;
  /** Another dialog (Feedback) is over this menu: it takes no keys or presses, and stays paused. */
  away?: boolean;
  /** Tells when the tank information is up, for the picture behind it. */
  onInfoChange?: (open: boolean) => void;
  /** Tells while a finger holds a button's words up, for the lettering behind them. */
  onHintHeld?: (held: boolean) => void;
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
  covered?: boolean;
  settings: Settings;
  onSettingsChange: (settings: Settings, control?: SettingControl) => void;
  onSettingsClose: () => void;
  /** How big the stage is shown, for the tank portrait's sharpness. */
  renderScale?: RenderScaleSource;
}) {
  const [motion] = useState(() => new PauseMotion());
  const [info, setInfo] = useState<'closed' | 'open' | 'closing'>('closed');
  const [settingsFrozen, setSettingsFrozen] = useState(false);
  const [infoFrozen, setInfoFrozen] = useState(false);
  const [settingsHotkeys, setSettingsHotkeys] = useState(false);
  const settingsControls = useRef<{ back: () => void }>(null);
  const [closing, setClosing] = useState(false);
  const [caption, setCaption] = useState('');
  const [held, setHeld] = useState(false);
  const captionPiece = PAUSE.pieces.find((piece) => piece.name === 'rollover_txt')!;
  const nodes = useRef(new Map<string, HTMLElement>());
  const layer = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const resumeRef = useRef(onResume);
  const infoSeen = useRef(false),
    resumeSent = useRef(false);
  useLayoutEffect(() => {
    resumeRef.current = onResume;
  }, [onResume]);
  useLayoutEffect(() => {
    if (!closing) motion.phase = covered || info === 'open' ? 'info' : 'menu';
  }, [covered, closing, info, motion]);
  useLayoutEffect(() => {
    if (!covered) (layer.current?.closest('[role="dialog"]') as HTMLElement | null)?.focus();
  }, [covered]);
  useLayoutEffect(() => {
    onInfoChange?.(info === 'open');
    return () => onInfoChange?.(false);
  }, [info, onInfoChange]);
  useLayoutEffect(() => {
    onHintHeld?.(held);
    return () => onHintHeld?.(false);
  }, [held, onHintHeld]);
  useLayoutEffect(() => {
    if (info !== 'closed')
      (layer.current?.closest('[role="dialog"]') as HTMLElement | null)?.focus();
  }, [info]);
  useLayoutEffect(
    () =>
      stage.subscribe({
        beforeStep: () => motion.advance(),
        draw: () => {
          if (layer.current) {
            layer.current.style.opacity = String(motion.layerAlpha);
            layer.current.dataset.pauseAlpha = String(motion.layerAlpha);
            layer.current.dataset.pauseAge = String(motion.age);
            layer.current.dataset.pausePhase = motion.phase;
          }
          if (dim.current) {
            dim.current.style.opacity = String(dimOpacity(SCREEN_DIM, motion.progressFraction));
            dim.current.dataset.dimProgress = String(motion.progress);
          }
          for (const [name, node] of nodes.current) {
            const p = motion.positions[name],
              piece = PAUSE.pieces.find((piece) => piece.name === name)!;
            node.style.transform = `translate(${p.x}px,${p.y}px) scale(${motion.scales[name]}) translate(${piece.bounds.x}px,${piece.bounds.y}px)`;
            node.style.opacity = String(
              name === 'btnPlay_mc'
                ? motion.playAlpha
                : name === 'Paused_mc'
                  ? motion.titleAlpha
                  : 1,
            );
          }
          if (motion.finished && !resumeSent.current) {
            resumeSent.current = true;
            resumeRef.current();
          }
        },
      }),
    [motion, stage],
  );
  const close = () => {
    if (closing) return;
    if (covered) {
      settingsControls.current?.back();
      return;
    }
    if (info === 'open') {
      motion.phase = 'menu';
      setInfo('closing');
    } else {
      motion.phase = 'closing';
      setClosing(true);
    }
  };
  const resume = () => {
    if (covered) onSettingsClose();
    motion.phase = 'closing';
    setClosing(true);
  };
  useImperativeHandle(
    controls,
    () => ({
      closeByPad: () => {
        if (covered || away || info !== 'closed') return;
        motion.phase = 'closing';
        setClosing(true);
      },
    }),
    [covered, away, info, motion],
  );
  const hover = (name = '', text = '') => {
    motion.hovered = name;
    setCaption(text);
  };
  const title = PAUSE.pieces.find((piece) => piece.name === 'Paused_mc')!;
  const pieceStyle = (piece: typeof title) => {
    const p = motion.positions[piece.name];
    return {
      left: 0,
      top: 0,
      width: piece.bounds.width,
      height: piece.bounds.height,
      transformOrigin: '0 0',
      transform: `translate(${p.x}px,${p.y}px) scale(${motion.scales[piece.name]}) translate(${piece.bounds.x}px,${piece.bounds.y}px)`,
    };
  };
  return (
    <Dialog
      title={covered ? 'Settings' : info === 'open' ? 'Tank information' : 'Paused'}
      className="stage-dialog pause-screen"
      closeKey={covered && settingsHotkeys ? undefined : closeKey || undefined}
      onClose={close}
      onShortcutClose={resume}
      active={!away}
      scrimClassName="pause-scrim"
      // The live game view stays visible behind this layer; it dims in and out with the pause. The
      // dim sits on the scrim, which covers the whole window, not in the box-sized dialog.
      behind={<DimLayer ref={dim} dim={SCREEN_DIM} progress={motion.progressFraction} />}
    >
      <div
        ref={layer}
        className="pause-button-layer"
        inert={closing}
        style={{ opacity: motion.layerAlpha }}
        data-pause-alpha={motion.layerAlpha}
        data-pause-age={motion.age}
        data-pause-phase={motion.phase}
      >
        <div
          data-pause-main
          inert={covered || info === 'open' || closing}
          aria-hidden={covered || info === 'open' || closing}
        >
          <div
            className="pause-title"
            ref={(node) => {
              if (node) nodes.current.set(title.name, node);
              else nodes.current.delete(title.name);
            }}
            style={pieceStyle(title)}
          >
            <BubbleText size={40}>paused</BubbleText>
          </div>
          {buttons.map((button) => {
            if (button.action === 'feedback' && !onFeedback) return null;
            const piece = PAUSE.pieces.find((piece) => piece.name === button.name)!;
            return (
              <button
                key={button.name}
                className="pause-orb"
                aria-label={button.label}
                data-pause-piece={button.name}
                style={pieceStyle(piece)}
                ref={(node) => {
                  if (node) nodes.current.set(button.name, node);
                  // A held finger shows the caption the way hovering does.
                  const release = holdHint(
                    () => {
                      hover(button.name, button.caption);
                      setHeld(true);
                    },
                    () => {
                      hover();
                      setHeld(false);
                    },
                  )(node);
                  return () => {
                    nodes.current.delete(button.name);
                    release?.();
                  };
                }}
                onPointerEnter={() => hover(button.name, button.caption)}
                onPointerLeave={() => hover()}
                onFocus={() => hover(button.name, button.caption)}
                onBlur={() => hover()}
                onClick={() => {
                  hover();
                  if (button.action === 'resume') close();
                  else if (button.action === 'info') {
                    setSettingsFrozen(true);
                    setInfoFrozen(false);
                    infoSeen.current = true;
                    motion.phase = 'info';
                    setInfo('open');
                  } else if (button.action === 'settings') {
                    setSettingsFrozen(false);
                    setInfoFrozen(true);
                    onSettings();
                  } else if (button.action === 'feedback') onFeedback?.();
                  else onMenu();
                }}
              >
                <Icon name={button.icon} size={20} />
              </button>
            );
          })}
          <div
            className="pause-caption"
            data-held={held || undefined}
            aria-live="polite"
            style={{
              left: captionPiece.x + captionPiece.bounds.x,
              top: captionPiece.y + captionPiece.bounds.y,
              width: captionPiece.bounds.width,
              height: captionPiece.bounds.height,
            }}
          >
            <span
              style={{
                display: 'block',
                position: 'relative',
                top: 2 + PAUSE.caption.size * (PAUSE.caption.ascent / 1024 - 1),
              }}
            >
              <BubbleText size={PAUSE.caption.size}>{caption || ' '}</BubbleText>
            </span>
          </div>
        </div>
        <SettingsPanel
          settings={settings}
          stage={stage}
          overPause
          embedded
          controller={settingsControls}
          onHotkeysChange={setSettingsHotkeys}
          active={covered}
          frozen={closing || settingsFrozen}
          onChange={onSettingsChange}
          onClose={onSettingsClose}
        />
        <TankInfoPanel
          pack={pack}
          poses={poses}
          tank={tank}
          stage={stage}
          renderScale={renderScale}
          efficient={settings.efficient}
          embedded
          frozen={closing || infoFrozen || !infoSeen.current}
          phase={info}
          onExitStart={() => {
            motion.phase = 'menu';
            setInfo('closing');
          }}
          onClose={() => {
            if (info === 'closing') setInfo('closed');
          }}
        />
      </div>
    </Dialog>
  );
}
