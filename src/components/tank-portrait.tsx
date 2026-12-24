'use client';
import { useEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { PoseReader } from '@/game/core/art/pose-store';
import { VISIBLE_AREA } from '@/game/core/constants';
import type { Tank } from '@/game/core/types';
import { NO_FIELD_LIGHT } from '@/game/core/world-light';
import type { RenderScaleSource } from '@/game/services/render-scale';
import { photorealPicturesWantedNow } from '@/game/services/photoreal-store';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { GuardedDraw } from './guarded-draw';
import { useOffscreenResolution } from './offscreen-resolution';
import { livePictures } from './photoreal-pictures-live';
import { PictureBoundary, remakePictures } from './picture-boundary';

/** A portrait that is not there after this long shows the loader, as the tank cards do. */
const LOADER_AFTER_MS = 150;

interface PortraitProps {
  pack: AssetPack;
  /** The world's poses: the portrait reads the tank's pose and keeps none of its own. */
  poses: PoseReader;
  tank: Tank;
  stage?: StageRuntime;
  renderScale?: RenderScaleSource;
  efficient?: boolean;
}

/** The current mounted tank above the blurred field; child clips keep their stage clock. */
export function TankPortrait(props: PortraitProps) {
  const [photoreal] = useState(photorealPicturesWantedNow);
  return (
    <PictureBoundary
      fallback={
        <span className="tank-portrait">
          <span className="tank-loader" aria-hidden="true" />
        </span>
      }
      spent={<span className="tank-portrait" aria-label={label(props.tank)} role="img" />}
    >
      {photoreal ? <PhotorealPortrait {...props} /> : <DrawnPortrait {...props} />}
    </PictureBoundary>
  );
}

function useResolution({ renderScale, efficient = false }: PortraitProps) {
  return useOffscreenResolution(renderScale, efficient, VISIBLE_AREA.width, VISIBLE_AREA.height);
}

const label = (tank: Tank) => `${tank.design.name} current appearance`;
const failure = <span role="alert">Tank preview could not start.</span>;

/**
 * The portrait in the photoreal film: the shared picture maker paints the live tank into this
 * canvas at each stage draw. While it cannot (no maker yet, a lost context, guns loading), the
 * last picture of this tank stays; the loader shows only while there was never one.
 */
function PhotorealPortrait(props: PortraitProps) {
  const { pack, poses, tank, stage } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const resolution = useResolution(props);
  const [ready, setReady] = useState(false);
  // The canvas holds a picture of this tank, current or not.
  const [pictured, setPictured] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState(false);
  // The picture maker is given up: no loader.
  const [gaveUp, setGaveUp] = useState(false);
  // The tank the canvas holds a picture of (null: none).
  const shownTank = useRef<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | undefined;
    async function start() {
      const { createPortraitView } = await import('@/game/render/portrait-view');
      const node = canvas.current;
      if (cancelled || !node) return;
      const view = createPortraitView(tank, pack, poses),
        live = livePictures.live();
      // The state of the tank the last paint was of (empty: none yet).
      let shown = '',
        seen = typeof IntersectionObserver === 'undefined';
      // This runs in the game loop: what a paint throws stays in this box, which shows its loader
      // while the maker is made again.
      const guard = new GuardedDraw(
        'the portrait',
        () => paint(),
        () => {
          shownTank.current = null;
          shown = '';
          setReady(false);
          setPictured(false);
          setTimeout(remakePictures);
          // Last: the canvas that failed may throw here too.
          node.getContext('2d')?.clearRect(0, 0, node.width, node.height);
        },
      );
      const paint = () => {
        if (!seen) return;
        const spent = live.spent();
        setGaveUp(spent);
        if (spent) {
          // Nothing is painted and nothing is read; only another tank's picture goes.
          if (shownTank.current !== null && shownTank.current !== tank.uid) {
            node.getContext('2d')?.clearRect(0, 0, node.width, node.height);
            shownTank.current = null;
            shown = '';
            setReady(false);
            setPictured(false);
          }
          return;
        }
        const light = stage?.backgroundLight(stage.alpha) ?? NO_FIELD_LIGHT,
          request = view.read(tank, resolution.current, light),
          state = `${request.uid}/${request.layout}/${request.shields?.length ?? 0}`;
        // Another tank's picture does not stay.
        if (shownTank.current !== null && shownTank.current !== request.uid) {
          node.getContext('2d')?.clearRect(0, 0, node.width, node.height);
          shownTank.current = null;
          shown = '';
        }
        if (live.paint(node, request) === 'ready') {
          shown = state;
          shownTank.current = request.uid;
        }
        setReady(shown === state);
        setPictured(shownTank.current !== null);
      };
      // A stage frame is no change: it does not cut a failure's pause short.
      const unsubscribe = stage?.subscribe({ draw: guard.frame }),
        stopListening = live.subscribe(guard.run),
        // The piece slides in and out: off screen it is not drawn.
        watch =
          typeof IntersectionObserver === 'undefined'
            ? null
            : new IntersectionObserver((entries) => {
                seen = entries[entries.length - 1]!.isIntersecting;
                guard.run();
              });
      watch?.observe(node);
      dispose = () => {
        guard.stop();
        watch?.disconnect();
        unsubscribe?.();
        stopListening();
        live.release();
        view.destroy();
      };
      guard.run();
    }
    void start().catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [pack, poses, tank, stage, resolution]);
  useEffect(() => {
    setSlow(false);
    if (pictured) return;
    const timer = setTimeout(() => setSlow(true), LOADER_AFTER_MS);
    return () => clearTimeout(timer);
  }, [pictured]);
  return (
    <span className="tank-portrait" aria-label={label(tank)} role="img">
      <canvas
        ref={canvas}
        aria-hidden="true"
        style={{ width: VISIBLE_AREA.width, height: VISIBLE_AREA.height }}
        data-picture={ready ? 'ready' : 'loading'}
      />
      {!pictured && slow && !error && !gaveUp ? (
        <span className="tank-loader" aria-hidden="true" />
      ) : null}
      {error ? failure : null}
    </span>
  );
}

/** The portrait of a chosen old look (`game/render/old-portrait.ts`). */
function DrawnPortrait(props: PortraitProps) {
  const { pack, poses, tank, stage } = props;
  const host = useRef<HTMLSpanElement>(null);
  const resolution = useResolution(props);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | undefined;
    async function start() {
      const { createOldPortrait } = await import('@/game/render/old-portrait');
      if (cancelled) return;
      const portrait = await createOldPortrait(tank, pack, poses, stage, resolution);
      if (cancelled) return portrait.destroy();
      dispose = portrait.destroy;
      portrait.canvas.setAttribute('aria-hidden', 'true');
      portrait.canvas.style.width = `${VISIBLE_AREA.width}px`;
      portrait.canvas.style.height = `${VISIBLE_AREA.height}px`;
      host.current?.appendChild(portrait.canvas);
    }
    void start().catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [pack, poses, tank, stage, resolution]);
  return (
    <span ref={host} className="tank-portrait" aria-label={label(tank)} role="img">
      {error ? failure : null}
    </span>
  );
}
