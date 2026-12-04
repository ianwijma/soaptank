import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = readFileSync(`${import.meta.dir}/../src/app/sw.js/worker.js`, 'utf8');

/** The worker with a stand-in for its global scope; counts the requests to take over. */
function loadWorker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  let takeovers = 0;
  const scope = {
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      (listeners[type] = listener),
    skipWaiting: () => takeovers++,
  };
  new Function('self', 'VERSION', 'PRECACHE', source)(scope, 'test', []);
  return {
    send: (from: object | null) => listeners.message!({ data: 'skip-waiting', source: from }),
    takeovers: () => takeovers,
  };
}

test('only a window can ask a waiting worker to take over', () => {
  const worker = loadWorker();
  // Another worker, a dedicated or shared worker, and a message without a sender.
  worker.send({});
  worker.send({ type: 'worker' });
  worker.send({ type: 'sharedworker' });
  worker.send(null);
  expect(worker.takeovers()).toBe(0);
  worker.send({ type: 'window' });
  expect(worker.takeovers()).toBe(1);
});
