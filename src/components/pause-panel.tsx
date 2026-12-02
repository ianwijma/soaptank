'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { PoseReader } from '@/game/core/art/pose-store';
import type { Tank, Settings } from '@/game/core/types';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { PAUSE, PauseMotion } from '@/game/core/pause-motion';
import { VISIBLE_AREA } from '@/game/core/constants';
import { BubbleText, Dialog, Icon } from './ui';
import { cssFontFamily } from './font-family';
import { TankInfoPanel } from './tank-info-panel';
import { PauseBackdrop } from './pause-backdrop';
import { SettingsPanel } from './settings-panel';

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
] as const;
const VISIBLE_VIEW_BOX = `0 0 ${VISIBLE_AREA.width} ${VISIBLE_AREA.height}`;
const pauseMatrix = (m: (typeof PAUSE.root)[number]['matrix']) =>
  `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.tx / 20} ${m.ty / 20})`;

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
}: {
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
  onSettingsChange: (settings: Settings, control?: 'shake' | 'efficiency') => void;
  onSettingsClose: () => void;
}) {
  const [motion] = useState(() => new PauseMotion());
  const [info, setInfo] = useState<'closed' | 'open' | 'closing'>('closed');
  const [settingsFrozen, setSettingsFrozen] = useState(false);
  const [infoFrozen, setInfoFrozen] = useState(false);
  const [settingsHotkeys, setSettingsHotkeys] = useState(false);
  const settingsControls = useRef<{ back: () => void }>(null);
  const [closing, setClosing] = useState(false);
  const [caption, setCaption] = useState('');
  const captionPiece = PAUSE.pieces.find((piece) => piece.name === 'rollover_txt')!;
  const nodes = useRef(new Map<string, HTMLElement>());
  const layer = useRef<HTMLDivElement>(null);
  const shade = useRef<SVGSVGElement>(null);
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
          if (shade.current)
            shade.current.style.opacity = String((PAUSE.shade.color[3] / 255) * motion.layerAlpha);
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
      closeKey={covered && settingsHotkeys ? undefined : closeKey}
      onClose={close}
      onShortcutClose={resume}
      scrimClassName="pause-bitmap-scrim"
    >
      <svg className="pause-root" viewBox={VISIBLE_VIEW_BOX} aria-hidden="true">
        {PAUSE.root.map((piece) => {
          return (
            <g key={piece.depth} transform={pauseMatrix(piece.matrix)}>
              <g transform={pauseMatrix(piece.textMatrix)}>
                {piece.glyphs.map((glyph, i) => (
                  <text
                    key={i}
                    x={glyph.x}
                    y={glyph.y}
                    fontSize={glyph.size}
                    fontFamily={cssFontFamily(glyph.font)}
                    fill={`rgb(${glyph.color.join(',')})`}
                  >
                    {glyph.text}
                  </text>
                ))}
              </g>
            </g>
          );
        })}
      </svg>
      <PauseBackdrop stage={stage} motion={motion} />
      {/* Multiply the flat shade by the source parent alpha before CSS clamps it. */}
      <svg
        ref={shade}
        className="pause-shade"
        viewBox={VISIBLE_VIEW_BOX}
        aria-hidden="true"
        style={{ opacity: (PAUSE.shade.color[3] / 255) * motion.layerAlpha }}
      >
        <rect
          transform={pauseMatrix(PAUSE.shade.matrix)}
          x={PAUSE.shade.bounds.x}
          y={PAUSE.shade.bounds.y}
          width={PAUSE.shade.bounds.width}
          height={PAUSE.shade.bounds.height}
          fill={`rgb(${PAUSE.shade.color.slice(0, 3).join(',')})`}
        />
      </svg>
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
                  else nodes.current.delete(button.name);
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
                  } else onMenu();
                }}
              >
                <Icon name={button.icon} size={20} />
              </button>
            );
          })}
          <div
            className="pause-caption"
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
