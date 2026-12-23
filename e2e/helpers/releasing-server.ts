import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test as base } from '@playwright/test';

const PHOTOREAL_BASE = '/photoreal/';
const FILES = 'src/game/render/photoreal/files.json';

/** The hash in a photoreal file's address: the first 16 hex digits of its SHA-256. */
const hashOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

/** The same JSON with another last space: another file of the same size. */
function changedJson(bytes: Buffer) {
  const changed = Buffer.from(bytes);
  if (changed.at(-1) !== 0x0a) throw new Error('the file does not end in a line break');
  changed[changed.length - 1] = 0x20;
  return changed;
}

/**
 * The built game behind a server of its own, which can release a new version: the same build with
 * the worker's `VERSION` changed. The browser takes that for a new worker, so the handover from
 * the old worker to the new one is the real one.
 */
async function releasingServer(upstream: string) {
  let releases = 0;
  /** The photoreal file the release changed, and its hash in the old and the new version. */
  let changed: { path: string; from: string; to: string } | null = null;
  /** The photoreal file the server fails to send. */
  let failing: string | null = null;
  const worker = await (await fetch(new URL('/sw.js', upstream))).text(),
    builtAt = /^const BUILD = "([^"]+)";$/m.exec(worker)![1]!;
  const server = createServer((request, response) => {
    void (async () => {
      const { pathname } = new URL(request.url!, upstream);
      if (failing && pathname === PHOTOREAL_BASE + failing) {
        response.writeHead(500, { 'cache-control': 'no-store' });
        response.end();
        return;
      }
      const answer = await fetch(new URL(request.url!, upstream));
      let body: Buffer = Buffer.from(await answer.arrayBuffer());
      if (pathname === '/sw.js' && releases)
        body = Buffer.from(
          body.toString().replace("const VERSION = '", `const VERSION = '${releases}-`),
        );
      // When it was built, by which a page and a worker know whether they are of one build.
      if (pathname.endsWith('.js') && releases)
        body = Buffer.from(body.toString().replaceAll(builtAt, `${builtAt}-${releases}`));
      if (changed) {
        // The new version's code and worker name the new file; the old one is gone.
        if (pathname.endsWith('.js'))
          body = Buffer.from(body.toString().replaceAll(changed.from, changed.to));
        if (pathname === PHOTOREAL_BASE + changed.path) body = changedJson(body);
      }
      response.writeHead(answer.status, {
        'content-type': answer.headers.get('content-type') ?? 'application/octet-stream',
        'cache-control': answer.headers.get('cache-control') ?? 'no-cache',
      });
      response.end(body);
    })().catch(() => response.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** Releases a new version; `changedFile` is a photoreal JSON file it changed. */
    release(changedFile?: string) {
      if (changedFile) {
        const bytes = readFileSync(`public${PHOTOREAL_BASE}${changedFile}`);
        changed = { path: changedFile, from: hashOf(bytes), to: hashOf(changedJson(bytes)) };
      }
      releases++;
    },
    /** From now on the server answers this photoreal file with an error; null: no file. */
    fail(file: string | null) {
      failing = file;
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** The address of a photoreal file as this build asks for it. */
export function photorealFileAddress(path: string) {
  const { files } = JSON.parse(readFileSync(FILES, 'utf8')) as {
    files: { path: string; hash: string }[];
  };
  return `${PHOTOREAL_BASE}${path}?v=${files.find((file) => file.path === path)!.hash}`;
}

/** A test whose pages open the built game on a `releasingServer`. */
export const test = base.extend<{ server: Awaited<ReturnType<typeof releasingServer>> }>({
  server: async ({}, use, testInfo) => {
    const server = await releasingServer(testInfo.project.use.baseURL!);
    await use(server);
    server.close();
  },
  baseURL: async ({ server }, use) => use(server.url),
});
