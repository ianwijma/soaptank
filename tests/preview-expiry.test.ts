import { describe, expect, test } from 'bun:test';
import { PREVIEW_TTL_MS, previewExpired } from '../src/game/core/preview-expiry';
import { expirePreviewStorage } from '../src/game/services/preview-expiry';
import { PREVIEW_STAMP_KEY, stampPreviewWrite } from '../src/game/services/preview-stamp';
import { UseReporter, USE_REPORT_KEY } from '../src/game/services/use-reports';

class FakeStorage {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

describe('previewExpired', () => {
  test('expires only after 7 days', () => {
    expect(previewExpired(PREVIEW_TTL_MS, 0)).toBe(false);
    expect(previewExpired(PREVIEW_TTL_MS + 1, 0)).toBe(true);
  });
  test('no stamp, a bad stamp or a future stamp expires nothing', () => {
    expect(previewExpired(1e12, null)).toBe(false);
    expect(previewExpired(1e12, undefined)).toBe(false);
    expect(previewExpired(1e12, Number.NaN)).toBe(false);
    expect(previewExpired(1000, 5000)).toBe(false);
  });
});

describe('expirePreviewStorage', () => {
  const NOW = 10 * PREVIEW_TTL_MS;
  function seeded(stamp: number | null) {
    const storage = new FakeStorage();
    storage.setItem('soaptank.profile.v1', 'a');
    storage.setItem('soaptank.profile.v1.2', 'b');
    storage.setItem('soaptank.profile.v1.selected', '1');
    storage.setItem(USE_REPORT_KEY, 'q');
    storage.setItem('other', 'keep');
    if (stamp !== null) storage.setItem(PREVIEW_STAMP_KEY, String(stamp));
    const removed: number[] = [];
    const runs = {
      expire: async (slot: number, cutoff: number) => {
        expect(cutoff).toBe(NOW - PREVIEW_TTL_MS);
        removed.push(slot);
        return true;
      },
    };
    return { storage, runs, removed };
  }

  test('an old stamp clears profile, queue and runs, then restamps', () => {
    const { storage, runs, removed } = seeded(NOW - PREVIEW_TTL_MS - 1);
    expect(expirePreviewStorage({ preview: true, storage, runs, now: NOW })).toBe(true);
    expect([...storage.data.keys()].sort()).toEqual([PREVIEW_STAMP_KEY, 'other'].sort());
    expect(storage.getItem(PREVIEW_STAMP_KEY)).toBe(String(NOW));
    expect(removed).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test('a recent stamp clears nothing', () => {
    const { storage, runs, removed } = seeded(NOW - 1000);
    expect(expirePreviewStorage({ preview: true, storage, runs, now: NOW })).toBe(false);
    expect(storage.getItem('soaptank.profile.v1')).toBe('a');
    expect(removed).toEqual([]);
  });

  test('no stamp starts the clock and keeps the data', () => {
    const { storage, runs, removed } = seeded(null);
    expect(expirePreviewStorage({ preview: true, storage, runs, now: NOW })).toBe(false);
    expect(storage.getItem(PREVIEW_STAMP_KEY)).toBe(String(NOW));
    expect(storage.getItem('soaptank.profile.v1')).toBe('a');
    expect(removed).toEqual([]);
  });

  test('production never clears or stamps', () => {
    const { storage, runs, removed } = seeded(0);
    expect(expirePreviewStorage({ preview: false, storage, runs, now: NOW })).toBe(false);
    expect(storage.getItem('soaptank.profile.v1')).toBe('a');
    expect(storage.getItem(PREVIEW_STAMP_KEY)).toBe('0');
    expect(removed).toEqual([]);
  });
});

describe('use reports in a preview build', () => {
  function make(disabled: boolean) {
    const calls: string[] = [];
    const timers: number[] = [];
    const store = new FakeStorage();
    const instance = new UseReporter({
      baseUrl: 'https://api.example.test',
      disabled,
      storage: store,
      fetch: (async (url: string | URL | Request) => {
        calls.push(String(url));
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
      randomId: () => 'abcdefghijklmnop0123',
      online: () => true,
      setTimer: (_run, ms) => timers.push(ms),
    });
    return { instance, calls, timers, store };
  }
  const use = { tank: 'foe-one', kind: 'enemy' } as unknown as Parameters<
    UseReporter['startRun']
  >[1][number];

  test('queues and sends nothing', async () => {
    const t = make(true);
    t.instance.startRun('p1', [use]);
    t.instance.addUses('p1', [use]);
    await t.instance.flush();
    expect(t.calls).toEqual([]);
    expect(t.timers).toEqual([]);
    expect(t.store.getItem(USE_REPORT_KEY)).toBeNull();
    expect(t.instance.waiting()).toBe(false);
  });

  test('production still queues', () => {
    const t = make(false);
    t.instance.startRun('p1', [use]);
    expect(t.store.getItem(USE_REPORT_KEY)).not.toBeNull();
  });
});

describe('stampPreviewWrite', () => {
  test('stamps in preview, not in production', () => {
    const preview = new FakeStorage();
    stampPreviewWrite(true, preview, 42);
    expect(preview.getItem(PREVIEW_STAMP_KEY)).toBe('42');
    const production = new FakeStorage();
    stampPreviewWrite(false, production, 42);
    expect(production.getItem(PREVIEW_STAMP_KEY)).toBeNull();
  });
});
