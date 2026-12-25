'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { iconScale } from '@/game/render/part-icon-scale';
import { tankShapes } from '@/game/render/tank-shapes';
import { photorealPicturesWantedNow } from '@/game/services/photoreal-store';
import type { PictureTarget } from '../photoreal-pictures';
import { livePictures } from '../photoreal-pictures-live';
import { paintShapes } from '../tank-card-renderer';
import { PictureBoundary } from '../picture-boundary';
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
  return (
    // Given up, the tile's own name (beside the icon in every list) stands alone, with no loader.
    <PictureBoundary
      key={type}
      fallback={<span className="tank-loader" aria-hidden="true" />}
      spent={<canvas className="editor-part-icon" width={SIZE} height={SIZE} aria-hidden="true" />}
    >
      {photoreal ? <PhotorealIcon design={design} /> : <DrawnIcon design={design} />}
    </PictureBoundary>
  );
}

type Design = Pick<TankDesign, 'parts'>;

/** How far past the list's edge an icon asks for its picture: about a row. */
const AHEAD = '100px';

/**
 * The box that scrolls an icon. The phone's sheet comes first: the lists in it grow to their
 * content.
 */
const scroller = (node: Element) =>
  node.closest('.editor-phone-sheet') ?? node.closest('.editor-placed-scroll, .editor-cards');

/** The part in the photoreal film: a still from the shared picture maker and its cache. */
function PhotorealIcon({ design }: { design: Design }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    dpr = usePixelRatio(),
    [ready, setReady] = useState(false),
    [slow, setSlow] = useState(false),
    // In view in its list, or nearly: only then is the picture asked for.
    [near, setNear] = useState(false),
    // What the canvas holds (the part and the pixel ratio).
    drawn = useRef(''),
    // Raised to ask again for a picture whose pixels were dropped from the cache.
    [again, setAgain] = useState(0),
    // The maker has tried as often as it does: no loader until the icon is asked for again.
    [gaveUp, setGaveUp] = useState(false),
    // What copying the picture threw after the render: thrown again here, for the box's boundary.
    [broken, setBroken] = useState<{ error: unknown } | null>(null);
  if (broken) throw broken.error;
  useEffect(() => {
    const node = canvas.current;
    if (!node || typeof IntersectionObserver === 'undefined') return setNear(true);
    const watch = new IntersectionObserver(
      (seen) => setNear(seen[seen.length - 1]!.isIntersecting),
      { root: scroller(node), rootMargin: AHEAD },
    );
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  // A layout effect: a picture already made is there in the icon's first frame.
  useLayoutEffect(() => {
    const key = `${design.parts[0]!.type}x${dpr}`;
    const show = (picture: PictureTarget) => {
      const node = canvas.current;
      if (!node || !picture.width) return false;
      node.width = picture.width;
      node.height = picture.height;
      const ctx = node.getContext('2d');
      if (!ctx) throw new Error('no 2D context');
      ctx.drawImage(picture, 0, 0);
      drawn.current = key;
      setReady(true);
      return true;
    };
    // A finished icon stays.
    if (drawn.current === key) return;
    // A tank of this one part: a picture reads nothing of a design but its parts.
    const alone = design as TankDesign;
    const made = livePictures.peek(alone, SIZE, dpr, 'icon');
    if (made && show(made)) return;
    setReady(false);
    setGaveUp(false);
    // Leaving before the picture is made takes the ask back.
    if (!near) return;
    let current = true;
    const ask = livePictures.ask(alone, SIZE, dpr, {
      kind: 'icon',
      gaveUp: () => current && setGaveUp(true),
    });
    void ask.done
      .then((picture) => {
        if (current && !(picture && show(picture))) setAgain((n) => n + 1);
      })
      .catch((error: unknown) => setBroken({ error }));
    return () => {
      current = false;
      ask.cancel();
    };
  }, [design, dpr, again, near]);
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
      {!ready && slow && !gaveUp ? <span className="tank-loader" aria-hidden="true" /> : null}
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
