'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { cardPictureScale } from '@/game/render/sharpness';
import { photorealWantedNow } from '@/game/services/photoreal-store';
import { askPhotorealPicture, type PhotorealPictures } from './photoreal-pictures';
import { cardKey, cardRenderer } from './tank-card-renderer';

// Photoreal for the look on the page: New only (not failed in this tab, or the test mode).
const photorealOn = photorealWantedNow;
// The photoreal picture maker brings in the GL code: fetched only where photoreal is wanted (never
// in the Classic look), at the first ask.
let loadedPictures: PhotorealPictures | null = null;
const loadPictures = async () =>
  (loadedPictures ??= (await import('./photoreal-pictures-live')).livePictures);
/**
 * A card's picture of a tank, drawn by the shared renderer once the card scrolls into view. It
 * is a still picture. It plays while the pointer is over it, and on a touch screen a tap on it
 * plays it (a second tap, or a tap on another card, stops it), so a tap on the picture does not
 * press the card's own button there. A card whose whole face opens something (the workshop's)
 * sets `tapPlays` to false: a tap goes on to the card, and the picture plays under the pointer only.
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
    // True while the picture shown is the photoreal one.
    photo = useRef(false),
    [near, setNear] = useState(false),
    // The picture is kept with the key it was drawn for, so a card that is given another tank
    // shows nothing, not the old tank, until the new picture is drawn.
    [shown, setShown] = useState({ key: '', src: '' }),
    // The picture of the frame being played; empty when the card shows its still picture.
    [frame, setFrame] = useState(''),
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
        // An old-look play that began while this was drawn ends: the photoreal picture stays.
        stopPlay.current?.();
        setShown({ key, src });
      }
    });
    return () => {
      current = false;
    };
  }, [near, key, tank, size, scale]);
  // Another tank or size ends the play; so does leaving the screen.
  useEffect(() => () => stopPlay.current?.(), [key]);
  // `wanted`: the pointer is on the card, or it was tapped, and it should play. If its still
  // picture is not drawn yet, it starts to play as soon as it is.
  const play = () => {
    wanted.current = true;
    // The old look would replace the photoreal picture while it plays: a photoreal picture stays
    // as it is on hover and tap (polish 1).
    if (!ready || stopPlay.current || photo.current) return;
    stopPlay.current = cardRenderer.play(
      tank,
      size,
      setFrame,
      () => {
        // Ended, by this card or by another tank starting to play.
        stopPlay.current = null;
        wanted.current = false;
        setFrame('');
      },
      undefined,
      scale,
    );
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
  }, [ready, autoplay]);
  return (
    <span
      ref={holder}
      className="tank-card-holder"
      data-playing={frame ? 'true' : 'false'}
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        touched.current = tapPlays && e.pointerType === 'touch';
      }}
      onPointerEnter={(e) => e.pointerType !== 'touch' && play()}
      onPointerLeave={(e) => e.pointerType !== 'touch' && stop()}
      onClick={(e) => {
        if (!touched.current) return;
        touched.current = false;
        // A tap plays the card; it does not also press the button the picture sits in.
        e.stopPropagation();
        if (wanted.current) stop();
        else play();
      }}
    >
      {ready ? (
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
