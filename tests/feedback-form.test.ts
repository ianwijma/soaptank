import { describe, expect, test } from 'bun:test';
import {
  canSendFeedback,
  clipFeedback,
  FEEDBACK_CATEGORIES,
  FEEDBACK_MAX_CHARACTERS,
  feedbackCounter,
  feedbackLength,
  feedbackOutcome,
  feedbackSentItems,
  feedbackSettings,
} from '../src/game/core/feedback-form';
import { buildFeedbackDetails } from '../src/game/core/feedback-details';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';

describe('message cap (decision 22)', () => {
  test('the cap is 2,000 characters', () => {
    expect(FEEDBACK_MAX_CHARACTERS).toBe(2000);
  });
  test('counts code points, as the backend does', () => {
    expect(feedbackLength('abc')).toBe(3);
    expect(feedbackLength('😀😀')).toBe(2);
  });
  test('a longer text is cut to 2,000 characters, never inside a character', () => {
    expect(clipFeedback('a'.repeat(2500))).toHaveLength(2000);
    const emoji = clipFeedback('😀'.repeat(2001));
    expect(feedbackLength(emoji)).toBe(2000);
    expect(emoji).toBe('😀'.repeat(2000));
    expect(clipFeedback('short')).toBe('short');
  });
  test('the counter shows the length and the cap with a thousands comma', () => {
    expect(feedbackCounter('')).toBe('0 / 2,000');
    expect(feedbackCounter('a'.repeat(1234))).toBe('1,234 / 2,000');
    expect(feedbackCounter('a'.repeat(2000))).toBe('2,000 / 2,000');
  });
  test('only a message with text once trimmed can be sent', () => {
    expect(canSendFeedback('')).toBe(false);
    expect(canSendFeedback('  \n ')).toBe(false);
    expect(canSendFeedback(' x ')).toBe(true);
    expect(canSendFeedback('a'.repeat(2000))).toBe(true);
    expect(canSendFeedback('a'.repeat(2001))).toBe(false);
  });
});

test('the categories are Bug, Idea and Other, with the backend values (decision 107)', () => {
  expect(FEEDBACK_CATEGORIES.map((c) => [c.value, c.label])).toEqual([
    ['bug', 'Bug'],
    ['idea', 'Idea'],
    ['other', 'Other'],
  ]);
});

describe('the outcome of a send (decision 108)', () => {
  test('201 with an issue number is sent', () => {
    expect(feedbackOutcome(201, { issue: 1234 })).toEqual({ kind: 'sent', issue: 1234 });
  });
  test('503 (no feedback secrets on the backend) is unavailable', () => {
    expect(feedbackOutcome(503, { error: 'feedback_unavailable' })).toEqual({
      kind: 'unavailable',
    });
  });
  test('every other answer is an error', () => {
    for (const status of [400, 403, 413, 429, 500, 502])
      expect(feedbackOutcome(status, { error: 'x' })).toEqual({ kind: 'error' });
    expect(feedbackOutcome(201, null)).toEqual({ kind: 'error' });
    expect(feedbackOutcome(201, { issue: 0 })).toEqual({ kind: 'error' });
    expect(feedbackOutcome(201, { issue: 1.5 })).toEqual({ kind: 'error' });
    expect(feedbackOutcome(201, { issue: '12' })).toEqual({ kind: 'error' });
    expect(feedbackOutcome(200, { issue: 12 })).toEqual({ kind: 'error' });
  });
});

describe('"Sent with your message"', () => {
  test('level 1 lists the game details only, naming the groups really sent', () => {
    const details = buildFeedbackDetails({
      build: { version: '0.2.0' },
      page: { area: 'menu' },
      device: { language: 'en' },
      screen: { windowWidth: 1 },
      settings: { shake: true },
      profile: { slot: 1 },
    });
    expect(feedbackSentItems(details)).toEqual([
      {
        id: 'details',
        title: 'Game details',
        text: 'Game version, page, browser, screen, settings, profile',
      },
    ]);
  });
  test('a run adds "run"', () => {
    const details = buildFeedbackDetails({ build: { version: '0.2.0' }, run: { frames: 3 } });
    expect(feedbackSentItems(details)[0].text).toBe('Game version, run');
  });
});

test('the settings carry their values and all eighteen bindings', () => {
  const out = feedbackSettings(DEFAULT_SETTINGS);
  expect(out.drawSize).toBe(DEFAULT_SETTINGS.drawSize);
  expect(out.soundVolume).toBe(DEFAULT_SETTINGS.soundVolume);
  expect(out.aimAssist).toBe(DEFAULT_SETTINGS.aimAssist);
  expect(Object.keys(out.bindings!).sort()).toEqual(
    ['h', 'g'].flatMap((p) => Array.from({ length: 9 }, (_, i) => `${p}${i + 1}`)).sort(),
  );
  expect(out.bindings!.h5).toBe(DEFAULT_SETTINGS.h5);
  // The builder keeps them all.
  expect(buildFeedbackDetails({ build: { version: '1' }, settings: out }).settings).toEqual(out);
});
