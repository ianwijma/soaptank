'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { PoseReader } from '@/game/core/art/pose-store';
import type { Tank } from '@/game/core/types';
import { TANK_INFO, TankInfoMotion, tankInfoFields } from '@/game/core/tank-info';
import { DEFAULT_HUD_LAYOUT, type HudLayout } from '@/game/core/hud-layout';
import { BubbleText, Dialog } from './ui';
import { TankPortrait } from './tank-portrait';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { STEPS_PER_SECOND, VISIBLE_AREA } from '@/game/core/constants';
import type { RenderScaleSource } from '@/game/services/render-scale';

const NO_OFFSET = { x: 0, y: 0 } as const;

/**
 * The words a screen reader hears for the panel's fields, from the field's name in the original
 * piece ("txtClass_txt"). The word is "Tier" everywhere (plan :348), whatever the field is called.
 */
const fieldLabel = (name: string) => {
  const label = name.replace('txt', '').replace('_txt', '');
  return label === 'Class' ? 'Tier' : label;
};

export function TankInfoPanel({
  pack,
  poses,
  tank,
  onClose,
  onExitStart,
  phase,
  embedded = false,
  stage,
  frozen = false,
  layout = DEFAULT_HUD_LAYOUT,
  renderScale,
  efficient,
}: {
  layout?: HudLayout;
  pack: AssetPack;
  poses: PoseReader;
  tank: Tank;
  onClose: () => void;
  onExitStart?: () => void;
  phase?: 'closed' | 'open' | 'closing';
  embedded?: boolean;
  stage?: StageRuntime;
  frozen?: boolean;
  renderScale?: RenderScaleSource;
  efficient?: boolean;
}) {
  // Inside the pause panel the pieces are in the panel's own 550x450 box, which `--panel-scale`
  // scales and centres on the view and which clips what is outside it: no view offset, and "out"
  // means out of the box. Standing alone, the layer is the view and the HUD layout centres them.
  const visible = embedded ? VISIBLE_AREA : layout.visible;
  const { x: dx, y: dy } = embedded ? NO_OFFSET : layout.offsets.tankInfo;
  const [motion] = useState(() => new TankInfoMotion(visible));
  useLayoutEffect(() => {
    motion.visible = visible;
  }, [motion, visible]);
  const [startedExit, setStartedExit] = useState(false);
  const closing = phase ? phase !== 'open' : startedExit;
  const nodes = useRef(new Map<string, HTMLElement>());
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useLayoutEffect(() => {
    if (phase) motion.exiting = phase !== 'open';
  }, [phase, motion]);
  useEffect(() => {
    const paint = () => {
      for (const [name, node] of nodes.current) {
        const p = motion.positions[name];
        node.style.transform = `translate(${p.x + dx}px,${p.y + dy}px)`;
      }
      if (motion.finished) closeRef.current();
    };
    if (stage)
      return stage.subscribe({
        beforeStep: () => {
          if (!frozen) motion.advance();
        },
        draw: paint,
      });
    let frame = 0,
      last = performance.now(),
      accumulator = 0;
    const tick = (now: number) => {
      accumulator += Math.min(100, now - last);
      last = now;
      while (accumulator >= 1000 / STEPS_PER_SECOND) {
        if (!frozen) motion.advance();
        accumulator -= 1000 / STEPS_PER_SECOND;
      }
      paint();
      if (motion.finished) {
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [motion, stage, frozen, dx, dy]);
  const exit = () => {
    motion.exiting = true;
    setStartedExit(true);
    onExitStart?.();
  };
  const fields = tankInfoFields(tank.design);
  const content = (
    <>
      <dl className="sr-only">
        {Object.entries(fields).map(([name, value]) => (
          <div key={name}>
            <dt>{fieldLabel(name)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {TANK_INFO.pieces.map((piece) => {
        const button = piece.name === 'btnBack_mc',
          image = piece.name === 'TankImage_mc';
        const p = motion.positions[piece.name];
        return (
          <div
            key={piece.name}
            className="tank-info-piece"
            data-info-piece={piece.name}
            ref={(node) => {
              if (node) nodes.current.set(piece.name, node);
              else nodes.current.delete(piece.name);
            }}
            style={{ transform: `translate(${p.x + dx}px,${p.y + dy}px)` }}
          >
            {!image && !button ? <InfoPiece name={piece.name} /> : null}
            {piece.fields.map((field) => (
              <InfoText key={field.name} field={field} text={fields[field.name]} />
            ))}
            {image && !closing ? (
              <TankPortrait
                tank={tank}
                pack={pack}
                poses={poses}
                stage={stage}
                renderScale={renderScale}
                efficient={efficient}
              />
            ) : null}
            {button ? (
              <button
                className="tank-info-back"
                disabled={closing}
                aria-label="BACK"
                onClick={exit}
                style={{
                  left: piece.bounds.x,
                  top: piece.bounds.y,
                  width: piece.bounds.width,
                  height: piece.bounds.height,
                }}
              >
                BACK
              </button>
            ) : null}
          </div>
        );
      })}
    </>
  );
  return embedded ? (
    <div className="tank-info-screen" inert={closing} aria-hidden={phase === 'closed'}>
      {content}
    </div>
  ) : (
    <Dialog title="Tank information" className="stage-dialog tank-info-screen" onClose={exit}>
      {content}
    </Dialog>
  );
}

function InfoText({
  field,
  text,
}: {
  field: (typeof TANK_INFO.pieces)[number]['fields'][number];
  text: string;
}) {
  return (
    <span
      className="tank-info-field"
      data-field={field.name}
      aria-hidden="true"
      style={{
        left: field.x,
        top: field.y,
        width: field.width,
        height: field.height,
        fontSize: field.size,
      }}
    >
      {text}
    </span>
  );
}

function InfoPiece({ name }: { name: string }) {
  if (name === 'Title_mc')
    return (
      <span className="tank-info-title">
        <BubbleText size={36}>tank information</BubbleText>
      </span>
    );
  if (name === 'ClassHealth_mc')
    return (
      <div className="tank-info-attributes">
        {['Tier', 'Speed', 'Armor'].map((label, i) => (
          <span key={label} style={{ left: 49 + i * 133 }}>
            <b>{label}</b>
            <i>{['□', '➜', '⬟'][i]}</i>
          </span>
        ))}
      </div>
    );
  return (
    <strong className="tank-info-category">
      {name === 'PrimaryWeapons_mc'
        ? 'Primary'
        : name === 'SecondaryWeapons_mc'
          ? 'Secondary'
          : 'Passive'}{' '}
      Weapons:
    </strong>
  );
}
