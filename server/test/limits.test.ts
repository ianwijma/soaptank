import { describe, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { MAX_CODE_LENGTH } from '../../src/game/core/tank-code-v2';
import { MAX_TANK_REQUEST_BYTES, tankBodyLimit } from '../src/limits';

function app() {
  const instance = new Hono();
  instance.post('/tanks', tankBodyLimit(), async (c) =>
    c.json({ length: (await c.req.text()).length }),
  );
  return instance;
}
const post = (body: string, headers: Record<string, string> = {}) =>
  app().request('/tanks', { method: 'POST', body, headers });

describe('the limit on a request that carries a tank', () => {
  test('holds a whole valid code with room around it', () => {
    expect(MAX_TANK_REQUEST_BYTES).toBeGreaterThan(MAX_CODE_LENGTH);
  });

  test('lets a request of the limit through', async () => {
    const response = await post('x'.repeat(MAX_TANK_REQUEST_BYTES));
    expect(response.status).toBe(200);
  });

  test('refuses one byte more with 413 and a JSON answer', async () => {
    const response = await post('x'.repeat(MAX_TANK_REQUEST_BYTES + 1));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: 'too_large' });
  });

  test('refuses a streamed body that gives no length, as soon as it is over', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(1024));
    let sent = 0;
    const response = await app().request('/tanks', {
      method: 'POST',
      body: new ReadableStream({
        pull(controller) {
          sent += chunk.length;
          controller.enqueue(chunk);
          if (sent > MAX_TANK_REQUEST_BYTES * 3) controller.close();
        },
      }),
      // @ts-expect-error Bun's request wants this for a streamed body.
      duplex: 'half',
    });
    expect(response.status).toBe(413);
  });

  test('over a real connection, a chunked body with no declared length is counted by the middleware', async () => {
    const server = Bun.serve({ port: 0, fetch: app().fetch });
    try {
      const chunk = new TextEncoder().encode('x'.repeat(1024));
      let sent = 0;
      const response = await fetch(`http://127.0.0.1:${server.port}/tanks`, {
        method: 'POST',
        body: new ReadableStream({
          pull(controller) {
            sent += chunk.length;
            controller.enqueue(chunk);
            if (sent > MAX_TANK_REQUEST_BYTES * 2) controller.close();
          },
        }),
        // @ts-expect-error Bun's fetch wants this for a streamed body.
        duplex: 'half',
      });
      expect(response.status).toBe(413);
    } finally {
      await server.stop(true);
    }
  });

  test('the server setting the program uses cuts off a body that declares more than the limit before any route sees it', async () => {
    const server = Bun.serve({
      port: 0,
      maxRequestBodySize: MAX_TANK_REQUEST_BYTES,
      fetch: app().fetch,
    });
    try {
      const url = `http://127.0.0.1:${server.port}/tanks`;
      const over = await fetch(url, {
        method: 'POST',
        body: 'x'.repeat(MAX_TANK_REQUEST_BYTES + 1),
      });
      expect(over.status).toBe(413);
      const at = await fetch(url, { method: 'POST', body: 'x'.repeat(MAX_TANK_REQUEST_BYTES) });
      expect(at.status).toBe(200);
    } finally {
      await server.stop(true);
    }
  });
});
