import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { throwawayApp, throwawayDatabase } from './helpers';

const open: { close(): void }[] = [];
afterEach(() => {
  for (const connection of open.splice(0))
    try {
      connection.close();
    } catch {
      // Already closed by the test.
    }
});
function app() {
  const made = throwawayApp();
  open.push(made.connection);
  return made;
}

describe('GET /healthz', () => {
  test('answers 200 ok, uncached, while the database answers', async () => {
    const response = await app().app.request('/healthz');
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('ok');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test('answers 503 when the database no longer does', async () => {
    const made = app();
    made.connection.close();
    const response = await made.app.request('/healthz');
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test('an app holds nothing but the database it was given: closing one leaves another up', async () => {
    const [first, second] = [app(), app()];
    first.connection.close();
    expect((await first.app.request('/healthz')).status).toBe(503);
    expect((await second.app.request('/healthz')).status).toBe(200);
  });
});

describe('answers that are not routes', () => {
  test('an unknown address is a JSON 404', async () => {
    const response = await app().app.request('/nothing-here');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
  });

  test('a failure inside the program is a JSON 500 that shows nothing of the failure', async () => {
    const connection = throwawayDatabase();
    open.push(connection);
    const instance = createApp(connection);
    instance.get('/boom', () => {
      throw new Error('secret detail');
    });
    const silent = console.error;
    console.error = () => {};
    try {
      const response = await instance.request('/boom');
      expect(response.status).toBe(500);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: 'internal' });
      expect(text).not.toContain('secret');
    } finally {
      console.error = silent;
    }
  });
});
