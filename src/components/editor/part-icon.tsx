'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { iconScale } from '@/game/render/part-icon-scale';
import { tankShapes } from '@/game/render/tank-shapes';
import { photorealPicturesWantedNow } from '@/game/services/photoreal-store';
import type { PictureTarget } from '../photoreal-pictures';
import { livePictures } from '../photoreal-pictures-live';
import { paintShapes } from '../tank-card-renderer';
import { usePixelRatio } from './use-pixel-ratio';

/** The side of an icon, in CSS pixels. */
const SIZE = 44;
/** A picture that is not there after this long shows the loader, as the tank cards do. */
const LOADER_AFTER_MS = 150;

/** A part drawn alone, upright, as big as fits the icon. */
export function PartIcon({ type }: { type: number }) {
  const [photoreal] = useState(photorealPicturesWantedNow);
  const design = useMemo(
    () => ({
      parts: [{ key: 'icon', type, x: 0, y: 0, rotation: 0, scale: 1, radius: 0, twin: '' }],
    }),
    [type],
  );
  return photoreal ? <PhotorealIcon design={design} /> : <DrawnIcon design={design} />;
}

type Design = Pick<TankDesign, 'parts'>;

/** The part in the photoreal film: a still from the shared picture maker and its cache. */
function PhotorealIcon({ design }: { design: Design }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    dpr = usePixelRatio(),
    [ready, setReady] = useState(false),
    [slow, setSlow] = useState(false),
    // Raised to ask again for a picture whose pixels were dropped from the cache.
    [again, setAgain] = useState(0);
  // A layout effect: a picture already made is there in the icon's first frame.
  useLayoutEffect(() => {
    const show = (picture: PictureTarget) => {
      const node = canvas.current;
      if (!node || !picture.width) return false;
      node.width = picture.width;
      node.height = picture.height;
      node.getContext('2d')?.drawImage(picture, 0, 0);
      setReady(true);
      return true;
    };
    // A tank of this one part: a picture reads nothing of a design but its parts.
    const alone = design as TankDesign;
    const made = livePictures.peek(alone, SIZE, dpr, 'icon');
    if (made && show(made)) return;
    setReady(false);
    let current = true;
    const ask = livePictures.ask(alone, SIZE, dpr, { kind: 'icon' });
    void ask.done.then((picture) => {
      if (current && !(picture && show(picture))) setAgain((n) => n + 1);
    });
    return () => {
      current = false;
      ask.cancel();
    };
  }, [design, dpr, again]);
  useEffect(() => {
    setSlow(false);
    if (ready) return;
    const timer = setTimeout(() => setSlow(true), LOADER_AFTER_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  return (
    <span className="editor-part-icon-holder">
      <canvas
        ref={canvas}
        className="editor-part-icon"
        width={SIZE}
        height={SIZE}
        aria-hidden="true"
        data-picture={ready ? 'ready' : 'loading'}
      />
      {!ready && slow ? <span className="tank-loader" aria-hidden="true" /> : null}
    </span>
  );
}

/** The part with the drawn art of a chosen old look. */
function DrawnIcon({ design }: { design: Design }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    dpr = usePixelRatio();
  const shapes = useMemo(() => tankShapes(design), [design]);
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    const pixels = Math.round(SIZE * dpr);
    if (element.width !== pixels) element.width = element.height = pixels;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixels, pixels);
    // Big parts shrink to fit; small ones are drawn a little larger so they can be told apart.
    const scale = iconScale(design.parts[0]!.type, shapes, SIZE);
    paintShapes(ctx, shapes, (pixels / 2) | 0, scale * dpr);
  }, [shapes, design, dpr]);
  return (
    <canvas
      ref={canvas}
      className="editor-part-icon"
      width={SIZE}
      height={SIZE}
      aria-hidden="true"
    />
  );
}
