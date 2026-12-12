import { afterEach, expect, test } from 'bun:test';
import { dynamic, GET } from '../src/app/feedback-config/route';

const NAME = 'SOAPTANK_TURNSTILE_SITE_KEY';
const before = process.env[NAME];
afterEach(() => {
  if (before === undefined) delete process.env[NAME];
  else process.env[NAME] = before;
});

// Decision 118: the site key is set on the deployment and read when asked, not at build time.
test('the route is answered on each request, never stored', () => {
  expect(dynamic).toBe('force-dynamic');
  expect(GET().headers.get('Cache-Control')).toBe('no-store');
});

test('the site key set on the deployment is handed to the browser, read at request time', async () => {
  process.env[NAME] = '0x4AAAAAAAtest';
  expect(await GET().json()).toEqual({ turnstileSiteKey: '0x4AAAAAAAtest' });
  process.env[NAME] = ' other ';
  expect(await GET().json()).toEqual({ turnstileSiteKey: 'other' });
});

test('no key set, or an empty one, is null: feedback cannot be sent', async () => {
  delete process.env[NAME];
  expect(await GET().json()).toEqual({ turnstileSiteKey: null });
  process.env[NAME] = '  ';
  expect(await GET().json()).toEqual({ turnstileSiteKey: null });
});
