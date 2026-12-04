'use client';
import { createPortal } from 'react-dom';
import { creatorDetailText } from '@/game/core/creator-details';
import { CREATOR_PALETTE } from '@/game/core/creator-palette';
import { partById } from '@/game/data/catalog';

/** The least free room, in CSS pixels, the strip's words fit above or beside the creator. */
const ROOM_ABOVE = 150,
  ROOM_BESIDE = 90,
  /** Below this a column beside is too narrow for all the words: the flavor goes across. */
  ROOM_ONE_COLUMN = 140;

export interface HeldStripPlace {
  /** The shell, which is the window and is not scaled: the strip is laid out in CSS pixels. */
  host: Element;
  side: 'above' | 'beside';
  /** From the window's top or left edge to the creator. */
  room: number;
  /** A narrow column beside: the creator's right has the same room, and takes the flavor. */
  split: boolean;
}

/**
 * Where a held part's words go (decided by the maintainer: a fixed strip at the top of the creator,
 * readable, never under the finger and over no button). The creator's own top is its toolbar, so
 * the strip is in the free window next to it: above on an upright screen, at the top left on a wide
 * one (and at the top right too where the left is narrow). Null where the window has neither, as
 * on a 4:3 tablet on its side.
 */
export function heldStripPlace(creator: Element): HeldStripPlace | null {
  const host = creator.closest('.site-shell') ?? document.body,
    box = creator.getBoundingClientRect(),
    style = getComputedStyle(creator),
    safe = (side: string) => parseFloat(style.getPropertyValue(`--safe-${side}`)) || 0;
  if (box.top - safe('top') >= ROOM_ABOVE)
    return { host, side: 'above', room: box.top, split: false };
  const beside = box.left - Math.max(safe('left'), safe('right'));
  if (beside < ROOM_BESIDE) return null;
  return { host, side: 'beside', room: box.left, split: beside < ROOM_ONE_COLUMN };
}

/** The words of a part's details, at a readable size, while a finger holds its row. */
export function CreatorHeldStrip({ id, place }: { id: number; place: HeldStripPlace }) {
  const part = partById(id);
  if (!part) return null;
  const fields = creatorDetailText(part);
  // The row panel's own labels, which are drawn lettering in its data.
  const [, points, complexity] = CREATOR_PALETTE.details.static.flatMap((piece) =>
    piece.glyphs ? [piece.glyphs.map((glyph) => glyph.text).join('')] : [],
  );
  const style = { ['--strip-room' as string]: `${place.room}px` },
    flavor = <p>{fields.flavor_txt}</p>;
  return createPortal(
    <>
      <div
        className="creator-held-strip"
        role="status"
        data-part={part.id}
        data-side={place.side}
        style={style}
      >
        <strong>{fields.name_txt}</strong>
        <p>
          {points} {fields.gunPoints_txt} · {complexity} {fields.bubblePoints_txt}
        </p>
        {fields.special_txt ? <p className="creator-held-special">{fields.special_txt}</p> : null}
        {fields.damage_txt || fields.summary_txt ? (
          <p>{[fields.damage_txt, fields.summary_txt].filter(Boolean).join(' · ')}</p>
        ) : null}
        {place.split ? null : flavor}
      </div>
      {place.split ? (
        <div className="creator-held-strip" data-side="across" style={style}>
          {flavor}
        </div>
      ) : null}
    </>,
    place.host,
  );
}
