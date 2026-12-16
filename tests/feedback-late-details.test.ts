import { describe, expect, test } from 'bun:test';
import { feedbackSentItems } from '../src/game/core/feedback-form';
import {
  buildFeedbackDetails,
  finalFeedbackDetails,
  withLateDetails,
  type FeedbackDetailsInput,
  type FeedbackLateDetails,
} from '../src/game/core/feedback-details';

const base: FeedbackDetailsInput = {
  build: { version: '1' },
  run: { kills: 3, frames: 900 },
  app: { online: true },
};

describe('late feedback details', () => {
  test('a late answer joins the details', () => {
    const joined = withLateDetails(base, {
      savedRunFrames: 840,
      storage: { usageBytes: 10, quotaBytes: 100 },
    });
    expect(joined.run?.savedRunFrames).toBe(840);
    expect(joined.app).toEqual({ online: true, storage: { usageBytes: 10, quotaBytes: 100 } });
    expect(base.run?.savedRunFrames).toBeUndefined();
  });

  test('a lookup past its bound is named once, however often the answer is applied', () => {
    const answer = { savedRunFrames: null, collectErrors: ['run:timeout'] };
    const once = withLateDetails(base, answer);
    expect(once.app?.collectErrors).toEqual(['run:timeout']);
    expect(withLateDetails(once, answer).app?.collectErrors).toEqual(['run:timeout']);
  });

  test('no answer leaves the details as they are', () => {
    expect(withLateDetails(base, undefined)).toBe(base);
  });

  test('a send that waits for a read that answers late carries its frame count', async () => {
    let answer!: (late: FeedbackLateDetails) => void;
    const late = new Promise<FeedbackLateDetails>((resolve) => (answer = resolve));
    // The details are built while the read is still open, as a Send before the read answers does.
    const sent = finalFeedbackDetails(base, late);
    let done = false;
    void sent.then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    answer({ savedRunFrames: 840 });
    expect((await sent).run?.savedRunFrames).toBe(840);
  });

  test('a lookup that fails leaves its fields out and the report still goes', async () => {
    const details = await finalFeedbackDetails(base, Promise.reject(new Error('idb')));
    expect(details.run).toEqual({ kills: 3, frames: 900 });
    expect(details.app).toEqual({ online: true });
  });

  test('a run file read that found none says so with null', async () => {
    const details = await finalFeedbackDetails(base, Promise.resolve({ savedRunFrames: null }));
    expect(details.run?.savedRunFrames).toBeNull();
  });

  test('from the menu a saved run gets its frame count in a run group of that field alone', () => {
    const menu: FeedbackDetailsInput = {
      build: { version: '1' },
      page: { area: 'menu' },
      settings: { shake: true },
    };
    const before = feedbackSentItems(buildFeedbackDetails(menu))[0].text;
    const joined = withLateDetails(menu, { savedRunFrames: 840 });
    expect(joined.run).toEqual({ savedRunFrames: 840 });
    expect(joined.page?.area).toBe('menu');
    expect(feedbackSentItems(buildFeedbackDetails(joined))[0].text).toBe(before);
    expect(buildFeedbackDetails(joined).run).toEqual({ savedRunFrames: 840 });
    // No saved run read: no run group is made up.
    expect(withLateDetails(menu, { savedRunFrames: null }).run).toBeUndefined();
  });

  test('no late lookup at all builds the details as given', async () => {
    expect((await finalFeedbackDetails(base, undefined)).run?.kills).toBe(3);
  });
});
