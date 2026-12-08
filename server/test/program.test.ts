import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_TANK_REQUEST_BYTES } from '../src/limits';
import { throwawayDirectory } from './helpers';

const ENTRY = join(import.meta.dir, '..', 'src', 'index.ts');

/** A port nobody is using right now. */
async function freePort(): Promise<number> {
  const probe = Bun.serve({ port: 0, fetch: () => new Response('') });
  const { port } = probe;
  await probe.stop(true);
  return port as number;
}

async function answers(port: number): Promise<Response> {
  for (let tries = 0; tries < 100; tries++) {
    try {
      return await fetch(`http://127.0.0.1:${port}/healthz`);
    } catch {
      await Bun.sleep(50);
    }
  }
  throw new Error('The program did not start listening.');
}

describe('the program (server/src/index.ts)', () => {
  test('serves /healthz on the configured port and data file, and stops cleanly on SIGTERM', async () => {
    const dir = throwawayDirectory();
    try {
      const port = await freePort();
      const databasePath = join(dir.path, 'data', 'soaptank.sqlite');
      const child = Bun.spawn(['bun', ENTRY], {
        env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATABASE_PATH: databasePath },
        stdout: 'ignore',
        stderr: 'ignore',
      });
      try {
        const response = await answers(port);
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('ok');
        expect(existsSync(databasePath)).toBe(true);
        // Nothing bigger than a tank request is read at all.
        const over = await fetch(`http://127.0.0.1:${port}/healthz`, {
          method: 'POST',
          body: 'x'.repeat(MAX_TANK_REQUEST_BYTES + 1),
        });
        expect(over.status).toBe(413);
      } finally {
        child.kill('SIGTERM');
      }
      expect(await child.exited).toBe(0);
    } finally {
      dir.remove();
    }
  }, 20000);

  test('a job name runs that job against the data file, prints one line of JSON and exits', async () => {
    const dir = throwawayDirectory();
    try {
      const databasePath = join(dir.path, 'soaptank.sqlite');
      const run = async (job: string) => {
        const child = Bun.spawn(['bun', ENTRY, job], {
          env: { ...process.env, DATABASE_PATH: databasePath },
          stdout: 'pipe',
          stderr: 'pipe',
        });
        const [code, out, err] = [
          await child.exited,
          await new Response(child.stdout).text(),
          await new Response(child.stderr).text(),
        ];
        return { code, out, err };
      };
      const first = await run('rollup');
      expect(first.code).toBe(0);
      expect(JSON.parse(first.out)).toMatchObject({ daysFolded: 0, usesFolded: 0, runsDropped: 0 });
      // Run again: the same, and nothing is left listening.
      expect((await run('rollup')).code).toBe(0);
      const weekly = await run('weekly-pack');
      expect(weekly.code).toBe(0);
      expect(JSON.parse(weekly.out)).toEqual({ built: [], empty: expect.any(Array) });
    } finally {
      dir.remove();
    }
  }, 30000);

  test('a job name it does not know is refused and the jobs are listed', async () => {
    const child = Bun.spawn(['bun', ENTRY, 'nothing'], {
      env: { ...process.env, DATABASE_PATH: ':memory:' },
      stdout: 'ignore',
      stderr: 'pipe',
    });
    const [code, stderr] = [await child.exited, await new Response(child.stderr).text()];
    expect(code).toBe(2);
    expect(stderr).toContain('rollup');
  });

  test('refuses to start on a bad PORT and says which variable', async () => {
    const child = Bun.spawn(['bun', ENTRY], {
      env: { ...process.env, PORT: 'not-a-port', DATABASE_PATH: ':memory:' },
      stdout: 'ignore',
      stderr: 'pipe',
    });
    const [code, stderr] = [await child.exited, await new Response(child.stderr).text()];
    expect(code).not.toBe(0);
    expect(stderr).toContain('PORT');
  });
});
