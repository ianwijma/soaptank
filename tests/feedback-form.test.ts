import { describe, expect, test } from 'bun:test';
import {
  addLeftOut,
  canSendFeedback,
  clipFeedback,
  FEEDBACK_LEFT_OUT_REASONS,
  FEEDBACK_CATEGORIES,
  FEEDBACK_MAX_CHARACTERS,
  feedbackCounter,
  feedbackLength,
  feedbackOutcome,
  feedbackSentItems,
  feedbackSettings,
  FEEDBACK_FILE_FIELDS,
  FEEDBACK_SAVE_MAX_BYTES,
  FEEDBACK_SAVE_MAX_UNZIPPED_BYTES,
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  refusedFiles,
  SCREENSHOT_QUALITIES,
  SCREENSHOT_SCALES,
  screenshotTries,
} from '../src/game/core/feedback-form';
import {
  ATTACHMENT_FIELDS,
  MAX_SAVE_BYTES,
  MAX_SAVE_UNZIPPED_BYTES,
  MAX_SCREENSHOT_BYTES,
} from '../server/src/feedback-attachments';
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
      tank: { name: 'x' },
      run: { frames: 3 },
    });
    // The row stays short (decisions 131 and 175): no longer than develop's 59 characters.
    const items = feedbackSentItems(details);
    expect(items).toEqual([
      {
        id: 'details',
        title: 'Game details',
        text: 'Game version, browser, screen, settings, tank, run',
      },
    ]);
    expect(items[0].text.length).toBeLessThanOrEqual(59);
  });
  test('a run adds "run"', () => {
    const details = buildFeedbackDetails({ build: { version: '0.2.0' }, run: { frames: 3 } });
    expect(feedbackSentItems(details)[0].text).toBe('Game version, run');
  });
  test('level 2: the screenshot, the save and the game details, in that order', () => {
    const details = buildFeedbackDetails({ build: { version: '0.2.0' } });
    expect(
      feedbackSentItems(details, { screenshot: true, profile: true, run: true }).map((item) => [
        item.id,
        item.title,
        item.text,
      ]),
    ).toEqual([
      ['screenshot', 'Screenshot', ''],
      ['save', 'Save', 'Profile, run'],
      ['details', 'Game details', 'Game version'],
    ]);
  });
  test('a file that is not sent has no row; the save names only what it holds', () => {
    const details = buildFeedbackDetails({ build: { version: '0.2.0' } });
    expect(feedbackSentItems(details, { profile: true }).map((item) => item.id)).toEqual([
      'save',
      'details',
    ]);
    expect(feedbackSentItems(details, { profile: true })[0].text).toBe('Profile');
    expect(feedbackSentItems(details, { run: true })[0].text).toBe('Run');
    expect(feedbackSentItems(details, { screenshot: false, profile: false, run: false })).toEqual(
      feedbackSentItems(details),
    );
  });
});

describe('files (level 2, decision 22)', () => {
  test('the caps are the backend’s own', () => {
    expect(FEEDBACK_SCREENSHOT_MAX_BYTES).toBe(MAX_SCREENSHOT_BYTES);
    expect(FEEDBACK_SAVE_MAX_BYTES).toBe(MAX_SAVE_BYTES);
    expect(FEEDBACK_SAVE_MAX_UNZIPPED_BYTES).toBe(MAX_SAVE_UNZIPPED_BYTES);
    expect([...FEEDBACK_FILE_FIELDS]).toEqual([...ATTACHMENT_FIELDS]);
  });

  test('a refused file is left out of the resend, with why; other answers are the outcome', () => {
    const all = ['screenshot', 'profile', 'run'] as const;
    expect(refusedFiles(413, { error: 'attachment_too_large', field: 'profile' }, all)).toEqual([
      { file: 'profile', reason: 'refused-too-large' },
    ]);
    // A field the report did not send, or none: all files go.
    expect(refusedFiles(413, { error: 'attachment_too_large', field: 'x' }, ['run'])).toEqual([
      { file: 'run', reason: 'refused-too-large' },
    ]);
    // A 400 that names a file: that file alone.
    expect(
      refusedFiles(400, { error: 'bad_body', message: '"run" is gzipped JSON.' }, all),
    ).toEqual([{ file: 'run', reason: 'refused' }]);
    // Without files, or for any other answer, nothing is sent again.
    expect(refusedFiles(400, { error: 'bad_body' }, [])).toBeNull();
    expect(refusedFiles(413, { error: 'attachment_too_large', field: 'run' }, [])).toBeNull();
    expect(refusedFiles(413, { error: 'details_too_large' }, all)).toBeNull();
    for (const status of [201, 403, 429, 502, 503])
      expect(refusedFiles(status, {}, all)).toBeNull();
  });

  test('a 400 of a report with diagnostics leaves that file out alone first (old backend, decision 175)', () => {
    const all = ['screenshot', 'profile', 'run', 'diagnostics'] as const;
    // Answers naming the diagnostics file, or no file (unknown field, part count): it goes alone.
    for (const message of [
      'Files go only in "screenshot", "profile", "run" and "diagnostics".',
      'Files go only in "screenshot", "profile" and "run".',
      '"diagnostics" is one file.',
      '"diagnostics" is a file.',
      '"diagnostics" is gzipped JSON.',
      'At most 7 parts.',
      'At most 8 parts.',
    ])
      expect(refusedFiles(400, { error: 'bad_body', message }, all)).toEqual([
        { file: 'diagnostics', reason: 'refused' },
      ]);
    // A screenshot-named answer drops the screenshot and keeps the diagnostics file.
    expect(
      refusedFiles(
        400,
        { error: 'bad_body', message: '"screenshot" is a WebP or JPEG picture.' },
        all,
      ),
    ).toEqual([{ file: 'screenshot', reason: 'refused' }]);
    // Without diagnostics, an answer that names no file is about the files sent: they all go.
    const rest = ['screenshot', 'profile', 'run'] as const;
    expect(refusedFiles(400, { error: 'bad_body', message: 'At most 7 parts.' }, rest)).toEqual(
      rest.map((file) => ({ file, reason: 'refused' as const })),
    );
    // A 400 that is not a recognized file refusal is the outcome.
    expect(refusedFiles(400, { error: 'bad_body' }, rest)).toBeNull();
    expect(refusedFiles(413, { error: 'attachment_too_large', field: 'diagnostics' }, all)).toEqual(
      [{ file: 'diagnostics', reason: 'refused-too-large' }],
    );
  });

  test('a 413 that names no file, of a report with diagnostics, leaves diagnostics out alone; other answers are never resent', () => {
    const all = ['screenshot', 'profile', 'run', 'diagnostics'] as const;
    // An old backend's whole-body cap answers `too_large` before it reads a field.
    expect(refusedFiles(413, { error: 'too_large' }, all)).toEqual([
      { file: 'diagnostics', reason: 'refused' },
    ]);
    // Answers about the text or the details are no reason to drop the diagnostics file alone.
    expect(refusedFiles(413, { error: 'details_too_large' }, all)).toBeNull();
    for (const message of [
      '"message" is text.',
      '"message" is 1 to 2000 characters.',
      '"category" is bug, idea or other, or left out.',
      '"details" is a JSON object.',
      'The body is multipart/form-data.',
    ])
      expect(refusedFiles(400, { error: 'bad_body', message }, all)).toBeNull();
    for (const error of ['turnstile_failed', 'rate_limited', 'origin_not_allowed'])
      for (const status of [403, 429]) expect(refusedFiles(status, { error }, all)).toBeNull();
    // Without diagnostics a nameless 413 is the outcome, as before.
    expect(refusedFiles(413, { error: 'too_large' }, ['screenshot', 'profile', 'run'])).toBeNull();
    // Never after the issue may exist: no 2xx, no 5xx, no missing answer.
    for (const status of [200, 201, 500, 502, 503, 504]) {
      expect(refusedFiles(status, { error: 'x' }, all)).toBeNull();
      expect(refusedFiles(status, null, all)).toBeNull();
    }
  });

  test('the diagnostics file has no row of its own: it is part of the game details', () => {
    const details = buildFeedbackDetails({ build: { version: '0.2.0' } });
    const items = feedbackSentItems(details, { profile: true, diagnostics: true });
    expect(items.map((item) => item.id)).toEqual(['save', 'details']);
    expect(items.map((item) => item.title)).not.toContain('Diagnostics');
    expect(feedbackSentItems(details, { diagnostics: false })).toEqual(
      feedbackSentItems(details, { diagnostics: true }),
    );
  });

  test('the files left out are added to the details, after the ones already there (decision 130)', () => {
    const details = buildFeedbackDetails({ build: { version: '1.0.0' } });
    // Always listed once a report goes, empty when every file is sent.
    expect(addLeftOut(details, [])).toEqual({
      build: { version: '1.0.0' },
      files: { leftOut: [] },
    });
    const first = addLeftOut(details, [{ file: 'run', reason: 'none' }]);
    const second = addLeftOut(first, [{ file: 'profile', reason: 'refused-too-large' }]);
    expect(second.files).toEqual({
      leftOut: [
        { file: 'run', reason: 'none' },
        { file: 'profile', reason: 'refused-too-large' },
      ],
    });
    // The details given are not changed.
    expect(details.files).toBeUndefined();
    expect(first.files?.leftOut).toHaveLength(1);
    // Every reason is one the builder keeps.
    for (const reason of FEEDBACK_LEFT_OUT_REASONS)
      expect(
        buildFeedbackDetails({
          build: { version: '1' },
          files: { leftOut: [{ file: 'run', reason }] },
        }).files,
      ).toEqual({ leftOut: [{ file: 'run', reason }] });
  });

  test('a screenshot is tried whole first, then smaller, each size at two qualities', () => {
    const tries = screenshotTries(1200, 1000);
    expect(tries[0]).toEqual({ width: 1200, height: 1000, quality: SCREENSHOT_QUALITIES[0] });
    expect(tries[1]).toEqual({ width: 1200, height: 1000, quality: SCREENSHOT_QUALITIES[1] });
    expect(tries[2]).toEqual({ width: 840, height: 700, quality: SCREENSHOT_QUALITIES[0] });
    expect(tries).toHaveLength(SCREENSHOT_SCALES.length * SCREENSHOT_QUALITIES.length);
    for (let i = 2; i < tries.length; i += 2)
      expect(tries[i].width).toBeLessThan(tries[i - 2].width);
  });

  test('a tiny picture never goes under one pixel and tries each size once', () => {
    const tries = screenshotTries(3, 2);
    expect(tries.every((t) => t.width >= 1 && t.height >= 1)).toBe(true);
    const sizes = tries.map((t) => `${t.width}x${t.height}`);
    expect(new Set(sizes).size).toBe(sizes.length / SCREENSHOT_QUALITIES.length);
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
