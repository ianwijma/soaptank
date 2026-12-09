/**
 * Preloaded into a program that a test starts as a process (`bun --preload <this file> index.ts
 * purge-retry`), so that the real program, with the real `cloudflarePurge`, can be tried without a
 * network. The program's calls to Cloudflare's API are answered here (`FAKE_CLOUDFLARE=up`: the purge
 * works; anything else: Cloudflare refuses it with a 500); every other call goes on to the real
 * `fetch`, so the error-report hook still reaches the test's own receiver.
 */
const real = globalThis.fetch;

globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://api.cloudflare.com/'))
    return process.env.FAKE_CLOUDFLARE === 'up'
      ? Response.json({ success: true })
      : Response.json({ success: false, errors: [{ code: 10000 }] }, { status: 500 });
  return real(input, init);
}) as typeof fetch;
