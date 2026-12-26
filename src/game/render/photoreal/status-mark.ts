// How the film marks an infected or a sticky tank (decision 307): its colours turn green or amber.
// This file decides the colour, its strength and the time of its flow for one tank; the shader
// (`film-shader-source.ts`) draws it. Pure: no Pixi and no DOM. Render only, nothing is written back.

import type { FilmTank } from '../tank-film-hook';

/** The fade in and out, in simulation steps (0.2 s): a paused game holds it. */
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

/** One per film. It holds only when each sticky tank became so, for the fade in. */
export class StatusMarks {
  private readonly since = new WeakMap<FilmTank, number>();

  /** Fills `into` for `tank` now; `moving` false holds the colours still. */
  read(tank: FilmTank, moving: boolean, into: StatusMark): StatusMark {
    const status = tank.status,
      age = tank.artAge ?? 0;
    // Infection lasts until the tank is gone: it only fades in.
    const infected = status && status.infect > 0 ? share(age - (tank.infectStartedAt ?? 0) + 1) : 0;
    // The game's own boss is not slowed by a sticky shot (it never counts its frames down).
    const left = status && !tank.boss ? status.sticky : 0;
    let sticky = 0;
    if (left > 0) {
      let since = this.since.get(tank);
      // First sight: a shot that just landed fades in, an older one is simply there.
      if (since === undefined || since > age)
        this.since.set(tank, (since = age - Math.max(0, STICKY_STEPS - left)));
      // A second hit starts the count again, not the fade in.
      sticky = Math.min(share(age - since + 1), share(left));
    } else this.since.delete(tank);
    // Infected lies over sticky, so it wins.
    const under = sticky * (1 - infected);
    into.strength = infected + under;
    into.amber = into.strength > 0 ? under / into.strength : 0;
    into.time = moving ? (age % TIME_WRAP_STEPS) / STEPS_PER_SECOND : MARK_STILL_TIME;
    return into;
  }
}
