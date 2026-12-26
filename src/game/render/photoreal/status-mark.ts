// How the film marks an infected or a sticky tank (decision 307): its colours turn green or amber.
// This file decides the colour, its strength and the time of its flow for one tank; the shader
// (`film-shader-source.ts`) draws it. Pure: no Pixi and no DOM. Render only, nothing is written back.

import type { FilmTank } from '../tank-film-hook';

/**
 * The fade in and out, in steps the rules ran (0.2 s). Fades and flow count `world.stats.frames`,
 * which stands still while the game is paused, a menu is open or a field collapses; a tank's art
 * age does not, so it only says how long ago something began, at the first sight of it.
 */
export const MARK_FADE_STEPS = 10;
/** A sticky shot's frames as it lands (`applyProjectileStatus`). */
const STICKY_STEPS = 81;
/** The flow's moment when nothing may move (reduced motion, Efficiency Mode). */
export const MARK_STILL_TIME = 4;
/** The flow's time starts again after this many steps, so the shader's numbers stay small. */
const TIME_WRAP_STEPS = 30000;
const STEPS_PER_SECOND = 50;

export interface StatusMark {
  /** 0 (none) to 1. */
  strength: number;
  /** The share of the colour that is amber (sticky); the rest is green (infected). */
  amber: number;
  /** Seconds, for the slow flow of the colours. */
  time: number;
}

export const newStatusMark = (): StatusMark => ({ strength: 0, amber: 0, time: 0 });

const share = (steps: number) => Math.max(0, Math.min(1, steps / MARK_FADE_STEPS));

/** What is kept of a marked tank between draws. */
interface Kept {
  /** The step of the latest draw. */
  at: number;
  /** The step at which its infection began to show. */
  infected?: number;
  /** How far its amber has risen, in steps up to `MARK_FADE_STEPS`; 0 when not sticky. */
  sticky: number;
}

/** One per film. */
export class StatusMarks {
  private readonly kept = new WeakMap<FilmTank, Kept>();

  /**
   * Fills `into` for `tank` at `steps` (`world.stats.frames`); `moving` false holds the colours
   * still. A film that has not seen the tank shows an older status at once.
   */
  read(tank: FilmTank, steps: number, moving: boolean, into: StatusMark): StatusMark {
    const status = tank.status;
    // The game's own boss is not slowed by a sticky shot (it never counts its frames down).
    const left = status && !tank.boss ? status.sticky : 0,
      ill = !!status && status.infect > 0;
    let infected = 0,
      sticky = 0;
    if (ill || left > 0) {
      let kept = this.kept.get(tank);
      // (A step count that went back is another run's.)
      if (kept && kept.at > steps) kept = undefined;
      const passed = kept ? steps - kept.at : 0,
        next: Kept = { at: steps, sticky: 0 };
      // Infection lasts until the tank is gone: it only fades in.
      if (ill) {
        const age = (tank.artAge ?? 0) - (tank.infectStartedAt ?? 0);
        next.infected = kept?.infected ?? steps - Math.max(0, age);
        infected = share(steps - next.infected + 1);
      }
      if (left > 0) {
        // It rises from where it is, also when a second hit comes while it fades out; a shot not
        // seen before starts at the frames it has been on.
        const risen = kept?.sticky ? kept.sticky + passed : Math.max(1, STICKY_STEPS - left + 1);
        next.sticky = Math.min(risen, left, MARK_FADE_STEPS);
        sticky = share(next.sticky);
      }
      this.kept.set(tank, next);
    } else this.kept.delete(tank);
    // Infected lies over sticky, so it wins.
    const under = sticky * (1 - infected);
    into.strength = infected + under;
    into.amber = into.strength > 0 ? under / into.strength : 0;
    into.time = moving ? (steps % TIME_WRAP_STEPS) / STEPS_PER_SECOND : MARK_STILL_TIME;
    return into;
  }
}
