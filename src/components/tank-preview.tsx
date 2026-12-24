'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { cardPictureScale } from '@/game/render/sharpness';
import { photorealPicturesWantedNow } from '@/game/services/photoreal-store';
import type { PictureTarget } from './photoreal-pictures';
import { livePictures } from './photoreal-pictures-live';
import { cardKey, cardRenderer } from './tank-card-renderer';
import { PictureBoundary } from './picture-boundary';

/** A picture that is not there after this long shows the loader, so a fast one does not flash it. */
const LOADER_AFTER_MS = 150;

// The stop of the card that plays now (old look or photoreal): one tank plays at a time.
let stopOther: (() => void) | null = null;

/**
 * A screen with tank pictures keeps the picture maker while it is open, and has it made before the
 * first card asks. Every card holds for itself; a screen whose cards come later calls this too.
 */
export function usePictureHold() {
  useEffect(() => (photorealPicturesWantedNow() ? livePictures.hold() : undefined), []);
}

/**
 * Copies a finished picture onto the card's canvas; false when its pixels are gone (evicted). A copy
 * that fails throws: asked again for, it would only fail again.
 */
function show(canvas: HTMLCanvasElement | null, picture: PictureTarget | HTMLImageElement) {
  if (!canvas || !picture.width) return false;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2D context');
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(picture, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  return true;
}

/**
 * A card's picture of a tank, on the card's own canvas. A picture already made is there in the
 * card's first frame; else the box stays empty, with a small loader after a moment, until the
 * shared picture maker (the old looks: the shared card renderer) has drawn it, once the card
 * scrolls into view. It is a still picture. It plays while the pointer is over it, and on a touch
 * screen a tap on it plays it (a second tap, or a tap on another card, stops it). A tap on an old
 * picture does not press the card's own button there; a tap on a photoreal one also reaches the
 * card (decision 272). A card whose whole face opens something (the workshop's) sets `tapPlays`
 * to false: a tap goes on to the card, and the picture plays under the pointer only.
 */
export function TankPreview(props: PreviewProps) {
  const { tank, size = 130 } = props;
  return (
    <PictureBoundary
      key={tank.name}
      fallback={
        <span className="tank-card-holder" style={{ width: size, height: size }}>
          <span className="tank-loader" aria-hidden="true" />
        </span>
      }
      spent={
        <span
          className="tank-card-holder"
          style={{ width: size, height: size }}
          role="img"
          aria-label={`${tank.name} tank`}
        />
      }
    >
      <Preview {...props} />
    </PictureBoundary>
  );
}

interface PreviewProps {
  tank: TankDesign;
  size?: number;
  tapPlays?: boolean;
  /** Plays as soon as it is drawn, and for as long as it is on screen (the workshop's tank page). */
  autoplay?: boolean;
}

function Preview({ tank, size = 130, tapPlays = true, autoplay = false }: PreviewProps) {
  const holder = useRef<HTMLSpanElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    stopPlay = useRef<(() => void) | null>(null),
    resume = useRef<() => void>(() => {}),
    touched = useRef(false),
    wanted = useRef(false),
    // The key of the still picture that is on the canvas (empty: none).
    onCanvas = useRef(''),
    // The old look's still, kept to put it back after a play.
    oldStill = useRef<HTMLImageElement | null>(null),
    [inView, setInView] = useState(false),
    // Stays true once the card has been in view.
    [near, setNear] = useState(false),
    // The canvas pixels per card pixel the picture is drawn with: what the screen shows the card
    // with (the stage's draw size and the pixel ratio), measured where the card is.
    [scale, setScale] = useState(0),
    // The key whose picture is shown: a card given another tank is loading again at once.
    [shownKey, setShownKey] = useState(''),
    // Raised to ask again for a picture whose pixels were dropped from the cache.
    [again, setAgain] = useState(0),
    [slow, setSlow] = useState(false),
    // The maker has tried as often as it does: no loader until the picture is asked for again.
    [gaveUp, setGaveUp] = useState(false),
    // True once a played frame stands in for the still picture.
    [playing, setPlaying] = useState(false),
    // What drawing threw off the render path: thrown again here, for the box's own boundary.
    [broken, setBroken] = useState<{ error: unknown } | null>(null),
    key = `${cardKey(tank, size)}x${scale}`,
    ready = scale > 0 && shownKey === key;
  if (broken) throw broken.error;
  usePictureHold();
  useLayoutEffect(() => {
    const node = holder.current;
    if (!node) return;
    // A window resize says the screen, its pixel ratio or the stage's draw size changed.
    const measure = () => setScale(cardPictureScale(node.getBoundingClientRect().width / size));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [size, inView]);
  useEffect(() => {
    const node = holder.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return setNear(true);
    }
    const watch = new IntersectionObserver(
      (seen) => {
        const last = seen[seen.length - 1];
        setInView(last.isIntersecting);
        if (last.isIntersecting) {
          setNear(true);
          // A picture that plays by itself plays again when it scrolls back into view.
          resume.current();
        } else {
          wanted.current = false;
          stopPlay.current?.();
        }
      },
      { rootMargin: '120px' },
    );
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  // Another tank or size ends the play; so does leaving the screen. A layout effect, and before the
  // one that paints: the end of a play puts the still back, which must not come after the new one.
  useLayoutEffect(() => () => stopPlay.current?.(), [key]);
  useLayoutEffect(() => {
    if (!scale) return;
    if (onCanvas.current === key) return;
    if (onCanvas.current) {
      // Another tank or size: nothing, not the old tank, until the new picture is drawn.
      const node = canvas.current;
      node?.getContext('2d')?.clearRect(0, 0, node.width, node.height);
      onCanvas.current = '';
      setShownKey('');
    }
    const done = () => {
      onCanvas.current = key;
      setShownKey(key);
    };
    if (photorealPicturesWantedNow()) {
      const made = livePictures.peek(tank, size, scale);
      if (made && show(canvas.current, made)) return done();
      // A card out of view does not wait in the queue.
      if (!inView) return;
      let current = true;
      setGaveUp(false);
      const ask = livePictures.ask(tank, size, scale, {
        gaveUp: () => current && setGaveUp(true),
      });
      void ask.done
        .then((picture) => {
          if (!current) return;
          if (picture && show(canvas.current, picture)) done();
          else setAgain((n) => n + 1);
        })
        .catch((error: unknown) => setBroken({ error }));
      return () => {
        current = false;
        ask.cancel();
      };
    }
    if (!near) return;
    let current = true;
    const image = new Image();
    image.onload = () => {
      try {
        if (!current || !show(canvas.current, image)) return;
      } catch (error) {
        return setBroken({ error });
      }
      oldStill.current = image;
      done();
    };
    image.src = cardRenderer.picture(tank, size, scale);
    return () => {
      current = false;
    };
  }, [key, tank, size, scale, inView, near, again]);
  // `wanted`: the pointer is on the card, or it was tapped, and it should play. If its still
  // picture is not drawn yet, it starts to play as soon as it is.
  const play = () => {
    wanted.current = true;
    const node = canvas.current;
    if (!ready || !node || stopPlay.current) return;
    const photoreal = photorealPicturesWantedNow();
    // Set when the play ends, also when it ends at once (a broken renderer): its stop is not kept.
    let done = false,
      painted = false;
    const ended = () => {
      // Ended, by this card or by another tank starting to play.
      done = true;
      if (stopOther === stopPlay.current) stopOther = null;
      stopPlay.current = null;
      wanted.current = false;
      setPlaying(false);
      if (!painted) return;
      const still = photoreal ? livePictures.peek(tank, size, scale) : oldStill.current;
      try {
        if (still && show(canvas.current, still)) return;
      } catch {
        // Put back by the effect below, whose failure the box catches.
      }
      onCanvas.current = '';
      setAgain((n) => n + 1);
    };
    const frame = () => {
      painted = true;
      setPlaying(true);
    };
    // A photoreal picture plays in the photoreal film (decision 272); the old picture plays as the
    // old look. The two renderers each stop their own previous play, not each other's.
    stopOther?.();
    const stopNow = photoreal
      ? livePictures.play(tank, size, scale, node, frame, ended)
      : cardRenderer.play(
          tank,
          size,
          (src) => {
            const image = new Image();
            image.onload = () => {
              try {
                if (!done && show(canvas.current, image)) frame();
              } catch (error) {
                setBroken({ error });
              }
            };
            image.src = src;
          },
          ended,
          undefined,
          scale,
        );
    // A play that already ended leaves no stop behind, so the card can play again.
    if (done) return;
    stopPlay.current = stopNow;
    stopOther = stopNow;
  };
  resume.current = () => {
    if (!autoplay) return;
    wanted.current = true;
    if (ready && !stopPlay.current) play();
  };
  const stop = () => {
    // A picture that plays by itself does not stop when the pointer leaves it.
    if (autoplay) return;
    wanted.current = false;
    stopPlay.current?.();
  };
  useEffect(() => {
    if (autoplay) wanted.current = true;
    if (ready && wanted.current && !stopPlay.current) play();
  }, [ready, autoplay, key]);
  useEffect(() => {
    setSlow(false);
    if (ready) return;
    const timer = setTimeout(() => setSlow(true), LOADER_AFTER_MS);
    return () => clearTimeout(timer);
  }, [ready, key]);
  const pixels = Math.ceil(size * scale);
  return (
    <span
      ref={holder}
      className="tank-card-holder"
      data-playing={playing ? 'true' : 'false'}
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        touched.current = tapPlays && e.pointerType === 'touch';
      }}
      onPointerEnter={(e) => e.pointerType !== 'touch' && play()}
      onPointerLeave={(e) => e.pointerType !== 'touch' && stop()}
      onClick={(e) => {
        if (!touched.current) return;
        touched.current = false;
        // A tap on the old picture plays the card; it does not also press the button the picture
        // sits in. A photoreal tap plays it and reaches the card too (decision 272).
        if (!photorealPicturesWantedNow()) e.stopPropagation();
        if (wanted.current) stop();
        else play();
      }}
    >
      <canvas
        ref={canvas}
        className="tank-preview"
        width={pixels}
        height={pixels}
        style={{ width: size, height: size }}
        role="img"
        aria-label={`${tank.name} tank`}
        data-picture={ready ? 'ready' : 'loading'}
      />
      {!ready && slow && !gaveUp ? <span className="tank-loader" aria-hidden="true" /> : null}
    </span>
  );
}
