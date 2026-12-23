import type { TankDesign } from '@/game/core/types';
import { cardPictureScale } from '@/game/render/sharpness';
import type { PhotorealPictures } from './photoreal-pictures';

/*
 * Draws the pictures of the coming upgrade cards before the menu opens (docs/photoreal-only-spec.md,
 * section 5). It only reads the run: no random number is drawn and nothing is written. The queue
 * makes them one an idle moment, and only while frames are drawn in time.
 */

/** The share of the growth bar from which the coming cards are drawn. */
export const PREWARM_SHARE = 0.8;
/** The size of a suggested card's picture (`upgrade-panel.tsx`). */
export const UPGRADE_PICTURE_SIZE = 72;

/** What it reads of a run. */
export interface PrewarmRun {
  growth: number;
  readonly growthLength: number;
  readonly progression: { level: number };
  readonly player: { design: TankDesign };
  upcomingSuggested(): TankDesign[] | null;
}

/**
 * The scale the upgrade card will ask with: the stage's own scale, and the smaller card of a short
 * window (the same break as the CSS).
 */
export function upgradeCardScale(stageScale: number): number {
  const short =
    typeof window !== 'undefined' && !!window.matchMedia?.('(max-height: 460px)').matches;
  return cardPictureScale(stageScale * (short ? 0.7 : 1));
}

/** One for a run; called each frame, it asks once per level. */
export function upgradePrewarm(
  pictures: Pick<PhotorealPictures, 'ask' | 'prewarm'>,
  wanted: () => boolean,
  scale: () => number,
): (run: PrewarmRun) => void {
  let done = -1;
  return (run) => {
    const level = run.progression.level;
    if (level === done || run.growth < run.growthLength * PREWARM_SHARE) return;
    done = level;
    if (!wanted()) return;
    const cards = run.upcomingSuggested();
    if (!cards) return;
    for (const tank of cards)
      pictures.ask(tank, UPGRADE_PICTURE_SIZE, scale(), { priority: 'prewarm' });
    // The cards cannot be named: the maker and the guns at hand are made ready.
    if (!cards.length)
      void pictures.prewarm(
        run.player.design.parts.map((part) => part.type).filter((type) => type >= 2000),
      );
  };
}
