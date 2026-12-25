/*
 * The report from the crash pop-up (`docs/photoreal-only-spec.md`, section 4b; decisions 282 and
 * 283). Pure: the caller hands in what it read at the moment of the crash. Error text, stacks and log
 * lines are not cleaned, only cut to length (133). Only the fields `FeedbackDetailsInput` lists ride
 * along.
 */
import { clipErrorMessage, errorText } from './feedback-errors';
import type { FeedbackCrash, FeedbackDetailsInput } from './feedback-details';

/** The message the form opens with; no category is picked. The player can change it. */
export const CRASH_REPORT_MESSAGE = 'Game crash';

export type CrashKind = 'repair' | 'loop' | 'page';

export const CRASH_STACK_MAX = 4000;
export const CRASH_MESSAGE_MAX = 500;
export const CRASH_STEPS_KEPT = 20;
export const CRASH_LOG_LINES = 50;
export const CRASH_LOG_LINE_MAX = 200;
/** The most the `crash` group weighs as JSON. */
export const CRASH_GROUP_MAX_BYTES = 12 * 1024;
/** What a stack is never cut below, and how much goes at a time. */
const STACK_MIN = 200;
const STACK_CUT = 500;

/** The repair's log as `render/repair` keeps it (times in ms of the page's clock). */
export interface CrashRepairLog {
  tries: readonly { step: string; start: number; duration: number; ended: string }[];
  lost: readonly number[];
  restored: readonly number[];
  losses: number;
}

export interface CrashFacts {
  kind: CrashKind;
  error?: unknown;
  componentStack?: string;
  repair?: CrashRepairLog;
  /** Since the page started, ms. */
  sinceStart: number;
  /** Since the page was last hidden, ms; null when it never was. */
  sinceHidden: number | null;
  visible: boolean;
  /** The state of the rules' random generator. */
  randomState?: number;
  log: readonly string[];
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const seconds = (ms: number) => Math.round(ms / 100) / 10;

/** The last `max` characters go first: the start of a stack says where it threw. */
function shorten(text: string): string {
  return text.slice(0, Math.max(STACK_MIN, text.length - STACK_CUT));
}

/**
 * One cut of the group: the oldest log line, else the end of the longer stack. Null: there is
 * nothing left to cut.
 */
export function cutStacks(group: FeedbackCrash): FeedbackCrash | null {
  const stack = group.stack?.length ?? 0,
    component = group.componentStack?.length ?? 0;
  if (Math.max(stack, component) <= STACK_MIN) return null;
  return stack >= component
    ? { ...group, stack: shorten(group.stack!) }
    : { ...group, componentStack: shorten(group.componentStack!) };
}

export function fitCrash(group: FeedbackCrash, max = CRASH_GROUP_MAX_BYTES): FeedbackCrash {
  let fitted = group;
  while (bytes(fitted) > max) {
    if (fitted.log?.length) fitted = { ...fitted, log: fitted.log.slice(1) };
    else {
      const next = cutStacks(fitted);
      if (!next) break;
      fitted = next;
    }
  }
  return fitted;
}

function errorParts(facts: CrashFacts): { name: string; message: string; stack?: string } {
  const error = facts.error;
  if (error === undefined || error === null)
    return { name: 'PictureRepair', message: 'the picture was not repaired within 10 s' };
  const { name, message, stack } = error as Partial<Error>;
  return {
    name: typeof name === 'string' ? name : typeof error,
    message: typeof message === 'string' ? message : errorText(error),
    stack: typeof stack === 'string' ? stack : undefined,
  };
}

/** The `crash` group. */
export function crashGroup(facts: CrashFacts): FeedbackCrash {
  const { name, message, stack } = errorParts(facts);
  const group: FeedbackCrash = {
    kind: facts.kind,
    name: clipErrorMessage(name, 100),
    message: clipErrorMessage(message, CRASH_MESSAGE_MAX),
    stack: stack ? clipErrorMessage(stack, CRASH_STACK_MAX) : undefined,
    componentStack: facts.componentStack
      ? clipErrorMessage(facts.componentStack, CRASH_STACK_MAX)
      : undefined,
    repairSteps: facts.repair?.tries.slice(-CRASH_STEPS_KEPT).map((step) => ({
      step: step.step,
      start: seconds(step.start),
      duration: seconds(step.duration),
      ended: step.ended,
    })),
    contextLost: facts.repair?.lost.slice(-CRASH_STEPS_KEPT).map(seconds),
    contextRestored: facts.repair?.restored.slice(-CRASH_STEPS_KEPT).map(seconds),
    secondsSinceStart: seconds(facts.sinceStart),
    secondsSinceHidden: facts.sinceHidden === null ? undefined : seconds(facts.sinceHidden),
    visible: facts.visible,
    randomState: facts.randomState,
    log: facts.log
      .slice(-CRASH_LOG_LINES)
      .map((line) => clipErrorMessage(line, CRASH_LOG_LINE_MAX)),
  };
  return fitCrash(group);
}

/** The details of a crash report: the game's own, the crash group and the loss count. */
export function buildCrashReport(
  facts: CrashFacts,
  game: FeedbackDetailsInput,
  chip?: string,
): FeedbackDetailsInput {
  const renderer = chip?.trim();
  const losses = facts.repair?.losses;
  return {
    ...game,
    graphics:
      renderer || losses !== undefined
        ? {
            renderer: renderer ? clipErrorMessage(renderer, 200) : undefined,
            contextLostCount: losses,
          }
        : undefined,
    crash: crashGroup(facts),
  };
}

/** The report as it is once the repair succeeded after all. */
export function markRepaired(details: FeedbackDetailsInput): FeedbackDetailsInput {
  return details.crash
    ? { ...details, crash: { ...details.crash, repairSucceeded: true } }
    : details;
}
