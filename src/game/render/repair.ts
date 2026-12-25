// When the game's picture is repaired (decision 281, docs/photoreal-only-spec.md section 4). Pure:
// events and a clock go in, what to do comes out. No DOM and no timers of its own; whoever uses it
// sets one timer for `nextWake`. All waits count visible time only.
//
// Step A: the photoreal layer is attached again on the same context (without a layer: the picture
// is drawn again). Step B: a new renderer with a new canvas for the same World.
//
// The start of a run is such a hold too (`start`): its first try is the first renderer. Until the
// first picture no try has a time limit and there is no crash, and when the quick tries after it
// have failed, it gives up instead of going on at the slow pace.

import { DRAW_FAILURE_LIMIT } from './photoreal/startup-guard';

/** A lost context that is not back after this long gets step B. */
export const LOST_WAIT_MS = 3000;
/** The pauses before the quick tries: A, B, B. */
export const QUICK_PAUSES_MS = [0, 1000, 3000];
/** The pauses after them, then `SLOW_PAUSE_MS` again and again. */
export const SLOW_PAUSES_MS = [10000, 20000, 30000];
export const SLOW_PAUSE_MS = 30000;
/** From this long after the pace began, the pause is `LATE_PAUSE_MS`. */
export const LATE_AFTER_MS = 300000;
export const LATE_PAUSE_MS = 60000;
/** A new occasion brings the next try forward at most this often. */
export const AT_ONCE_GAP_MS = 5000;
/** The pace starts over after this long of good drawing. */
export const GOOD_DRAWING_MS = 60000;
/** A try that is not ready after this long is cleaned up. */
export const TRY_LIMIT_MS = 30000;
/** A hold this long is reported as a crash, once. */
export const CRASH_AFTER_MS = 10000;
/** How many tries, losses and restores the log keeps. */
export const LOG_LENGTH = 20;

export type StepKind = 'A' | 'B';

/** How a try ended. `lost`: the context went (again) under it. */
export type TryEnd = 'ok' | 'lost' | 'draw' | 'attach' | 'init' | 'timeout';

export type RepairEvent =
  | { type: 'lost' | 'restored' | 'drawFailed' | 'drawOk' | 'attachFailed' | 'tryOk' }
  | { type: 'tryFailed'; reason: TryEnd }
  /** The first renderer is being made: nothing is on screen yet. */
  | { type: 'start' }
  | { type: 'hidden' | 'visible' | 'input' | 'tick' };

export type RepairCommand =
  | { type: 'start'; step: StepKind }
  /** A failed try leaves nothing behind: the renderer goes, whole. */
  | { type: 'cleanUp' }
  | { type: 'crash' }
  | { type: 'healthy' }
  /** No first picture came: nothing more is tried until another `start`. */
  | { type: 'giveUp' };

/** What the crash report tells of the repair. Times are of the given clock. */
export interface RepairLog {
  tries: { step: StepKind; start: number; duration: number; ended: TryEnd }[];
  lost: number[];
  restored: number[];
  /** All losses, also those no longer listed. */
  losses: number;
}

export class Repair {
  readonly log: RepairLog = { tries: [], lost: [], restored: [], losses: 0 };
  private hiddenAt: number | null = null;
  private hiddenTotal = 0;
  private holdStart: number | null = null;
  private crashed = false;
  private lostAt: number | null = null;
  private failedDraws = 0;
  /** The next try must be step B. */
  private fresh = false;
  /** When the next try is due (visible time); null while one runs or nothing is wrong. */
  private due: number | null = null;
  private trying: { step: StepKind; since: number; start: number } | null = null;
  /** How many tries this pace has made. */
  private made = 0;
  private paceStart = 0;
  private atOnceAt = -Infinity;
  private goodSince: number | null = null;
  /** True until the first picture of the run. */
  private starting = false;

  /** `hasLayer`: whether there is a photoreal layer that step A could attach again. */
  constructor(private readonly hasLayer: () => boolean = () => true) {}

  /** True from the first sign of a broken picture until a try went well. */
  get holding() {
    return this.holdStart !== null;
  }

  /** The step that is running now. */
  get step(): StepKind | null {
    return this.trying?.step ?? null;
  }

  private visibleTime(now: number) {
    return (this.hiddenAt ?? now) - this.hiddenTotal;
  }

  handle(event: RepairEvent, now: number): RepairCommand[] {
    const out: RepairCommand[] = [];
    if (event.type === 'hidden') this.hiddenAt ??= now;
    else if (event.type === 'visible' && this.hiddenAt !== null) {
      this.hiddenTotal += now - this.hiddenAt;
      this.hiddenAt = null;
    }
    const time = this.visibleTime(now);
    switch (event.type) {
      case 'start':
        this.starting = true;
        this.holdStart = this.due = this.lostAt = null;
        this.failedDraws = this.made = 0;
        this.atOnceAt = -Infinity;
        this.goodSince = null;
        this.begin(time);
        this.trying = { step: 'B', since: time, start: now };
        break;
      case 'lost':
        if (this.lostAt !== null) break;
        this.lostAt = time;
        this.log.losses++;
        note(this.log.lost, now);
        this.begin(time);
        if (this.trying) this.end('lost', time, out);
        // The wait for the browser counts from the loss, also before an already planned try.
        this.plan(time, out);
        break;
      case 'restored':
        this.lostAt = null;
        note(this.log.restored, now);
        this.begin(time);
        this.plan(time, out);
        this.atOnce(time);
        break;
      case 'drawOk':
        this.failedDraws = 0;
        break;
      case 'drawFailed':
        if (++this.failedDraws < DRAW_FAILURE_LIMIT) break;
        this.failedDraws = 0;
        this.begin(time);
        if (!this.hasLayer()) this.fresh = true;
        if (this.trying) this.end('draw', time, out);
        this.plan(time, out);
        break;
      case 'attachFailed':
        this.begin(time);
        this.fresh = true;
        if (this.trying) this.end('attach', time, out);
        this.plan(time, out);
        break;
      case 'tryOk':
        if (this.trying) this.recover(time, out);
        break;
      case 'tryFailed':
        if (!this.trying) break;
        this.end(event.reason, time, out);
        this.plan(time, out);
        break;
      case 'visible':
      case 'input':
        this.atOnce(time);
        break;
    }
    this.advance(now, time, out);
    return out;
  }

  /** How long until `tick` has something to do; null while hidden or with nothing to wait for. */
  nextWake(now: number): number | null {
    if (this.hiddenAt !== null || this.holdStart === null) return null;
    const waits: number[] = [];
    if (this.trying) {
      if (!this.starting) waits.push(this.trying.since + TRY_LIMIT_MS);
    } else if (this.due !== null) waits.push(this.startable(this.due));
    if (!this.crashed && !this.starting) waits.push(this.holdStart + CRASH_AFTER_MS);
    return waits.length ? Math.max(0, Math.min(...waits) - this.visibleTime(now)) : null;
  }

  private startable(due: number) {
    return this.lostAt === null ? due : Math.max(due, this.lostAt + LOST_WAIT_MS);
  }

  private begin(time: number) {
    if (this.holdStart !== null) return;
    this.holdStart = time;
    this.crashed = false;
    this.fresh = false;
    if (this.goodSince !== null && time - this.goodSince >= GOOD_DRAWING_MS) {
      this.made = 0;
      this.atOnceAt = -Infinity;
    }
    if (this.made === 0) this.paceStart = time;
  }

  private pause(time: number) {
    const quick = QUICK_PAUSES_MS[this.made];
    if (quick !== undefined) return quick;
    if (time - this.paceStart >= LATE_AFTER_MS) return LATE_PAUSE_MS;
    return SLOW_PAUSES_MS[this.made - QUICK_PAUSES_MS.length] ?? SLOW_PAUSE_MS;
  }

  private plan(time: number, out: RepairCommand[]) {
    if (this.trying) return;
    if (this.starting && this.made >= QUICK_PAUSES_MS.length) {
      this.holdStart = this.due = null;
      out.push({ type: 'giveUp' });
      return;
    }
    this.due ??= time + this.pause(time);
  }

  private atOnce(time: number) {
    if (this.due === null || this.due <= time || time - this.atOnceAt < AT_ONCE_GAP_MS) return;
    this.due = this.atOnceAt = time;
  }

  private note(ended: TryEnd, time: number) {
    const trying = this.trying!;
    note(this.log.tries, {
      step: trying.step,
      start: trying.start,
      duration: time - trying.since,
      ended,
    });
    this.trying = null;
  }

  private end(reason: TryEnd, time: number, out: RepairCommand[]) {
    this.note(reason, time);
    // At the start a try cut off by a hidden page is not counted: it runs again on return.
    if (this.starting && this.hiddenAt !== null && this.made > 0) this.made--;
    // A lost context may still come back to this renderer; anything else leaves nothing of it,
    // so that the next try must be a new one.
    if (reason !== 'lost') {
      this.fresh = true;
      out.push({ type: 'cleanUp' });
    }
  }

  private recover(time: number, out: RepairCommand[]) {
    // A start that went well at once is no repair.
    if (this.starting && this.made === 0) this.trying = null;
    else this.note('ok', time);
    this.starting = false;
    this.holdStart = this.due = this.lostAt = null;
    this.failedDraws = 0;
    this.goodSince = time;
    out.push({ type: 'healthy' });
  }

  private advance(now: number, time: number, out: RepairCommand[]) {
    if (this.hiddenAt !== null || this.holdStart === null) return;
    if (this.trying && !this.starting && time - this.trying.since >= TRY_LIMIT_MS) {
      this.end('timeout', time, out);
      this.plan(time, out);
    }
    if (!this.crashed && !this.starting && time - this.holdStart >= CRASH_AFTER_MS) {
      this.crashed = true;
      out.push({ type: 'crash' });
    }
    if (this.trying || this.due === null || time < this.startable(this.due)) return;
    // A is only the first try of a pace, and only on a context that is there.
    const step: StepKind = this.made === 0 && !this.fresh && this.lostAt === null ? 'A' : 'B';
    this.made++;
    this.fresh = false;
    this.due = null;
    // Step B asks for a new context: the old one's loss no longer counts.
    if (step === 'B') this.lostAt = null;
    this.trying = { step, since: time, start: now };
    out.push({ type: 'start', step });
  }
}

function note<T>(list: T[], item: T) {
  list.push(item);
  if (list.length > LOG_LENGTH) list.shift();
}
