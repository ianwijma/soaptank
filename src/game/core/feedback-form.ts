/**
 * The Feedback dialog's rules (docs/feedback-plan.md, section 9, level 1): the message cap, the
 * optional category, what a send's answer means and what the "Sent with your message" column
 * lists. Pure: no browser, no network; the dialog and the feedback service use it.
 */
import type { Settings } from './types';
import type { FeedbackDetails, FeedbackSettings } from './feedback-details';

/** Decision 22: at most 2,000 characters. Counted as the backend counts them, by code point. */
export const FEEDBACK_MAX_CHARACTERS = 2000;

/** Decision 107: Bug, Idea and Other; none has to be picked. The values are the backend's. */
export const FEEDBACK_CATEGORIES = [
  { value: 'bug', label: 'Bug' },
  { value: 'idea', label: 'Idea' },
  { value: 'other', label: 'Other' },
] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number]['value'];

/** The message's length as the counter shows it and the backend checks it: code points. */
export function feedbackLength(text: string): number {
  return Array.from(text).length;
}

/** The text cut to the cap, without splitting a character made of two UTF-16 units. */
export function clipFeedback(text: string): string {
  return feedbackLength(text) <= FEEDBACK_MAX_CHARACTERS
    ? text
    : Array.from(text).slice(0, FEEDBACK_MAX_CHARACTERS).join('');
}

/** A message the backend takes: 1 to 2,000 characters once trimmed. */
export function canSendFeedback(text: string): boolean {
  const length = feedbackLength(text.trim());
  return length >= 1 && length <= FEEDBACK_MAX_CHARACTERS;
}

/** "0 / 2,000". */
export function feedbackCounter(text: string): string {
  const group = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${group(feedbackLength(text))} / ${group(FEEDBACK_MAX_CHARACTERS)}`;
}

/**
 * What a send ended in (decision 108). `unavailable`: the game cannot reach the feedback service
 * (no site key, no API address, no network, or the backend has no feedback secrets: 503).
 * `error`: anything else that is not a created issue.
 */
export type FeedbackOutcome =
  { kind: 'sent'; issue: number } | { kind: 'error' } | { kind: 'unavailable' };

/** The backend's answer (`POST /api/feedback`): 201 with `{ issue }`, 503 without its secrets. */
export function feedbackOutcome(status: number, body: unknown): FeedbackOutcome {
  if (status === 503) return { kind: 'unavailable' };
  if (status !== 201 || typeof body !== 'object' || body === null) return { kind: 'error' };
  const issue = (body as { issue?: unknown }).issue;
  return typeof issue === 'number' && Number.isSafeInteger(issue) && issue > 0
    ? { kind: 'sent', issue }
    : { kind: 'error' };
}

/**
 * One row of the "Sent with your message" column. Level 1 sends text reports only, so the game
 * details are the one row; level 2 adds the screenshot and the save as rows of their own.
 */
export interface FeedbackSentItem {
  id: string;
  title: string;
  text: string;
}

const GROUP_WORDS: [keyof FeedbackDetails, string][] = [
  ['build', 'game version'],
  ['page', 'page'],
  ['device', 'browser'],
  ['screen', 'screen'],
  ['graphics', 'graphics'],
  ['input', 'input'],
  ['settings', 'settings'],
  ['tank', 'tank'],
  ['run', 'run'],
  ['profile', 'profile'],
];

/** The rows for the details that are really sent: only the groups they hold are named. */
export function feedbackSentItems(details: FeedbackDetails): FeedbackSentItem[] {
  const words = GROUP_WORDS.filter(([group]) => details[group] !== undefined).map(([, w]) => w);
  const text = words.join(', ');
  return [
    {
      id: 'details',
      title: 'Game details',
      text: text ? text[0].toUpperCase() + text.slice(1) : '',
    },
  ];
}

/** The settings as a report carries them: the values and the bindings, nothing else. */
export function feedbackSettings(settings: Settings): FeedbackSettings {
  const bindings: Record<string, string> = {};
  for (const prefix of ['h', 'g'] as const)
    for (let n = 1; n <= 9; n++) {
      const key = `${prefix}${n}` as keyof Settings;
      bindings[key] = String(settings[key]);
    }
  return {
    drawSize: settings.drawSize,
    soundVolume: settings.soundVolume,
    musicVolume: settings.musicVolume,
    shake: settings.shake,
    efficient: settings.efficient,
    swapSticks: settings.swapSticks,
    aimAssist: settings.aimAssist,
    bindings,
  };
}
