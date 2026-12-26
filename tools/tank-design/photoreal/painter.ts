/*
 * The Bun side of the photoreal pictures: serves `page.ts` and the photoreal files to one headless
 * Chromium (software GL) and asks it to paint.
 */
import { chromium, type Browser } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TankDesign } from '../../../src/game/core/types';
import type { TankBubble } from '../../../src/game/render/tank-shapes';
import { photorealFile } from '../../photoreal-file';
import type { PaintJob } from './page';

export interface Painter {
  measure(design: TankDesign, bubbles?: TankBubble[]): Promise<number>;
  /** A PNG of the tank. */
  paint(job: PaintJob): Promise<Buffer>;
  close(): Promise<void>;
}

const HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Tank painter</title><link rel="icon" href="data:,"><body><script type="module" src="/page.js"></script></body></html>`;

export async function openPainter(
  // Both for the tests: other photoreal files, and a shorter wait for guns that do not come.
  options: { photorealRoot?: string; gunTimeoutMs?: number } = {},
): Promise<Painter> {
  const build = await Bun.build({
    entrypoints: [resolve(import.meta.dir, 'page.ts')],
    target: 'browser',
    minify: true,
  });
  if (!build.success) throw new AggregateError(build.logs, 'Could not build the tank painter');
  const bundle = await build.outputs[0]!.text();
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === '/') return new Response(HTML, { headers: { 'content-type': 'text/html' } });
      if (path === '/page.js')
        return new Response(bundle, { headers: { 'content-type': 'application/javascript' } });
      if (path.startsWith('/photoreal/')) return photorealFile(path, options.photorealRoot);
      return new Response('Not found', { status: 404 });
    },
  });
  let browser: Browser | undefined;
  const close = async () => {
    try {
      await browser?.close();
    } finally {
      server.stop(true);
    }
  };
  const errors = new Set<string>();
  /** The same error with what the page said, which is where the cause usually is. */
  const explain = (error: unknown) => {
    const message = (error instanceof Error ? error.message : String(error))
      .replace(/^(page\.)?evaluate: (Error: )?/, '')
      .split('\n    at ')[0];
    return new Error([message, ...[...errors].slice(0, 5).map((e) => `  page: ${e}`)].join('\n'));
  };
  try {
    try {
      browser = await chromium.launch({
        executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
        args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      });
    } catch (error) {
      const why = (error instanceof Error ? error.message : String(error)).split('\n')[0];
      throw new Error(
        `Could not start the browser (${why}). Run "bunx playwright install chromium", or use --flat, which needs no browser.`,
      );
    }
    const page = await browser.newPage();
    page.on('pageerror', (error) => errors.add(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.add(message.text());
    });
    page.on('response', (response) => {
      if (response.status() >= 400)
        errors.add(`${response.status()} ${new URL(response.url()).pathname}`);
    });
    try {
      await page.goto(`http://127.0.0.1:${server.port}/`);
      await page.evaluate((ms) => window.tankPainter.start(ms), options.gunTimeoutMs);
    } catch (error) {
      throw explain(error);
    }
    return {
      async measure(design, bubbles) {
        try {
          return await page.evaluate((a) => window.tankPainter.measure(a.design, a.bubbles), {
            design,
            bubbles,
          });
        } catch (error) {
          throw explain(error);
        }
      },
      async paint(job) {
        try {
          const png = await page.evaluate((j) => window.tankPainter.paint(j), job);
          return Buffer.from(png, 'base64');
        } catch (error) {
          throw explain(error);
        }
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
