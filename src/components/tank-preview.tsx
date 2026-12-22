'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { cardPictureScale } from '@/game/render/sharpness';
import { photorealWantedNow } from '@/game/services/photoreal-store';
import { askPhotorealPicture, type PhotorealPictures } from './photoreal-pictures';
import { sharedPick } from './tap-delay';
import { cardKey, cardRenderer } from './tank-card-renderer';

// Photoreal for the look on the page: New only (not failed in this tab, or the test mode).
const photorealOn = photorealWantedNow;
// The photoreal picture maker brings in the GL code: fetched only where photoreal is wanted (never
// in the Classic look), at the first ask.
let loadedPictures: PhotorealPictures | null = null;
// The stop of the card that plays now (old look or photoreal): one tank plays at a time.
let stopOther: (() => void) | null = null;
const loadPictures = async () =>
  (loadedPictures ??= (await import('./photoreal-pictures-live')).livePictures);
/**
 * A card's picture of a tank, drawn by the shared renderer once the card scrolls into view. It
 * is a still picture. It plays while the pointer is over it, and on a touch screen a tap on it
 * plays it (a second tap, or a tap on another card, stops it), so a tap on the old picture does not
 * press the card's own button there. A photoreal picture plays the same way in the photoreal film
 * (frames painted into this card's canvas), and its tap also reaches the card (decision 272), after
 * `TAP_PICK_DELAY_MS` so the motion is seen (decision 273). A
 * card whose whole face opens something (the workshop's) sets `tapPlays` to false: a tap goes on to
 * the card, and the picture plays under the pointer only.
 */
export function TankPreview({
  tank,
  size = 130,
  tapPlays = true,
  autoplay = false,
}: {
  tank: TankDesign;
  size?: number;
  tapPlays?: boolean;
  /** Plays as soon as it is drawn, and for as long as it is on screen (the workshop's tank page). */
  autoplay?: boolean;
}) {
  const holder = useRef<HTMLSpanElement>(null),
    stopPlay = useRef<(() => void) | null>(null),
    resume = useRef<() => void>(() => {}),
    touched = useRef(false),
    wanted = useRef(false),
    // A photoreal touch tap waits TAP_PICK_DELAY_MS before it reaches the card (decision 273).
    // One pick waits at a time across all cards; this token says which card's it is.
    me = useMemo(() => ({}), []),
    forwarding = useRef(false),
    // True while the picture shown is the photoreal one.
    photo = useRef(false),
    [near, setNear] = useState(false),
    // The picture is kept with the key it was drawn for, so a card that is given another tank
    // shows nothing, not the old tank, until the new picture is drawn.
    [shown, setShown] = useState({ key: '', src: '' }),
    // The picture of the frame being played; empty when the card shows its still picture.
    [frame, setFrame] = useState(''),
    // True once a photoreal frame is painted into the canvas: it then stands in for the picture.
    [painted, setPainted] = useState(false),
    canvas = useRef<HTMLCanvasElement>(null),
    // The newest photoreal frame, for a canvas that is not mounted yet when it arrives.
    latest = useRef<ImageData | null>(null),
    // The canvas pixels per card pixel the picture is drawn with: what the screen shows the card
    // with (the stage's draw size and the pixel ratio), measured where the card is. 0 until measured.
    [scale, setScale] = useState(0),
    key = useMemo(() => `${cardKey(tank, size)}x${scale}`, [tank, size, scale]),
    ready = shown.key === key && !!shown.src;
  useEffect(() => {
    const node = holder.current;
    if (!near || !node) return;
    // A window resize says the screen, its pixel ratio or the stage's draw size changed.
    const measure = () => setScale(cardPictureScale(node.getBoundingClientRect().width / size));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [near, size]);
  useEffect(() => {
    const node = holder.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    // Kept after the first draw: a card that scrolls out of view stops playing.
    const watch = new IntersectionObserver(
      (seen) => {
        const last = seen[seen.length - 1];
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
  useEffect(() => {
    if (!near || !scale) return;
    // With the photoreal look on, a picture already made is shown at once; else the old picture
    // stands in until the photoreal one is drawn, and stays if it cannot be (decision 237).
    const made = photorealOn() ? loadedPictures?.peek(tank, size, scale) : undefined;
    photo.current = !!made;
    setShown({ key, src: made ?? cardRenderer.picture(tank, size, scale) });
    if (made || !photorealOn()) return;
    let current = true;
    void askPhotorealPicture(true, loadPictures, tank, size, scale).then((src) => {
      // Rechecked: photoreal may have failed in this tab while the picture was drawn.
      if (current && src && photorealOn()) {
        photo.current = true;
        // An old-look play that began while this was drawn ends (its end clears `wanted`); a wanted
        // play then starts again in the photoreal film, when the new picture is shown (see below).
        const again = wanted.current;
        stopPlay.current?.();
        wanted.current = again;
        setShown({ key, src });
      }
    });
    return () => {
      current = false;
    };
  }, [near, key, tank, size, scale]);
  // Another tank or size ends the play; so does leaving the screen.
  // A pick this card holds back goes too: no pick of a tank that is no longer shown.
  useEffect(
    () => () => {
      stopPlay.current?.();
      sharedPick.cancel(me);
    },
    [key, me],
  );
  // `wanted`: the pointer is on the card, or it was tapped, and it should play. If its still
  // picture is not drawn yet, it starts to play as soon as it is.
  const play = () => {
    wanted.current = true;
    if (!ready || stopPlay.current) return;
    // Set when the play ends, also when it ends at once (a broken renderer): its stop is not kept.
    let done = false;
    const ended = () => {
      // Ended, by this card or by another tank starting to play.
      done = true;
      if (stopOther === stopPlay.current) stopOther = null;
      stopPlay.current = null;
      wanted.current = false;
      latest.current = null;
      setFrame('');
      setPainted(false);
    };
    // A photoreal picture plays in the photoreal film, painted into this card's canvas (decision
    // 272); the old picture plays as the old look. `loadedPictures` is set once `photo` is.
    // The two renderers each stop their own previous play, not each other's: one tank plays at a time.
    stopOther?.();
    const stopNow =
      photo.current && loadedPictures
        ? loadedPictures.play(
            tank,
            size,
            scale,
            (image) => {
              const ctx = canvas.current?.getContext('2d');
              if (ctx) ctx.putImageData(image, 0, 0);
              else latest.current = image;
              setPainted(true);
            },
            ended,
          )
        : cardRenderer.play(tank, size, setFrame, ended, undefined, scale);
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
  // The held-back tap goes to the card as a click of its own, which our onClick lets pass. It is an
  // untrusted click, and no card handler needs user activation: they only pick, edit or toggle a
  // tank (upgrade cards, "All tanks" rows, favorite chips, version picker, workshop cards); none
  // asks for fullscreen, vibration, pointer lock, clipboard or window.open, and the audio unlock
  // already ran on the real tap's pointerdown (game-shell `onPointerDownCapture`).
  const forward = () => {
    forwarding.current = true;
    holder.current?.click();
    forwarding.current = false;
  };
  const stop = () => {
    // A picture that plays by itself does not stop when the pointer leaves it.
    if (autoplay) return;
    wanted.current = false;
    stopPlay.current?.();
  };
  useEffect(() => {
    if (autoplay) wanted.current = true;
    // `shown.src` too: the photoreal picture arriving ends an old-look play that is still wanted.
    if (ready && wanted.current && !stopPlay.current) play();
  }, [ready, autoplay, shown.src]);
  // A frame that came before the canvas was mounted is painted as it mounts.
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (ctx && latest.current) ctx.putImageData(latest.current, 0, 0);
  }, [painted]);
  const pixels = Math.ceil(size * scale);
  return (
    <span
      ref={holder}
      className="tank-card-holder"
      data-playing={frame || painted ? 'true' : 'false'}
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        touched.current = tapPlays && e.pointerType === 'touch';
      }}
      onPointerEnter={(e) => e.pointerType !== 'touch' && play()}
      onPointerLeave={(e) => e.pointerType !== 'touch' && stop()}
      onClick={(e) => {
        // The click this card sends on to the card after the delay: let it pass.
        if (forwarding.current) {
          forwarding.current = false;
          return;
        }
        if (!touched.current) return;
        touched.current = false;
        // A tap on the old picture plays the card; it does not also press the button the picture
        // sits in.
        if (!photo.current) {
          e.stopPropagation();
          if (wanted.current) stop();
          else play();
          return;
        }
        // A photoreal tap plays it at once and reaches the card after a short while, so the motion
        // is seen (decisions 272, 273). A second tap while it waits does nothing: one pick.
        e.stopPropagation();
        e.preventDefault();
        // A tap on another card replaces the pick that waits (only the newest card is picked).
        if (!sharedPick.start(me, forward)) return;
        if (!stopPlay.current) play();
      }}
    >
      {ready && painted ? (
        <canvas
          ref={canvas}
          className="tank-preview"
          width={pixels}
          height={pixels}
          style={{ width: size, height: size }}
          role="img"
          aria-label={`${tank.name} tank`}
        />
      ) : ready ? (
        <img
          className="tank-preview"
          width={size}
          height={size}
          src={frame || shown.src}
          alt={`${tank.name} tank`}
        />
      ) : null}
    </span>
  );
}
