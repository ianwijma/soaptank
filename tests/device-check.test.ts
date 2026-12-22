import { expect, test } from 'bun:test';
import {
  DEVICE_CHECK_TRIES,
  checkDevice,
  type DeviceCheckEnv,
} from '../src/game/render/photoreal/device-check';

// The device check when the game opens (step 2a, section 2): one small context, the film shader,
// the chip name, and the context released.

function fakeGl(renderer = 'Fake Chip 9000') {
  return {
    RENDERER: 1,
    getExtension: (name: string) =>
      name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 2 } : null,
    getParameter: (what: number) => (what === 2 ? renderer : 'masked'),
  } as unknown as WebGL2RenderingContext;
}

function envOf(options: {
  contexts?: (boolean | 'throws')[];
  shader?: { ok: boolean; log: string } | 'throws';
}) {
  const log = { made: 0, released: 0, shaders: 0 };
  const contexts = [...(options.contexts ?? [true])];
  const env: DeviceCheckEnv = {
    makeContext() {
      log.made++;
      const next = contexts.shift() ?? false;
      if (next === 'throws') throw new Error('no canvas');
      if (!next) return null;
      return { gl: fakeGl(), release: () => void log.released++ };
    },
    shaderWorks() {
      log.shaders++;
      const shader = options.shader ?? { ok: true, log: '' };
      if (shader === 'throws') throw new Error('driver crashed');
      return shader;
    },
  };
  return { env, log };
}

test('a working device: ok, with the chip name, and the context is released', () => {
  const { env, log } = envOf({});
  expect(checkDevice(env)).toEqual({
    ok: true,
    webgl2: true,
    shader: true,
    shaderLog: '',
    renderer: 'Fake Chip 9000',
  });
  expect(log).toEqual({ made: 1, released: 1, shaders: 1 });
});

test('a context that cannot be made is tried 3 times inside one check, then it fails', () => {
  const { env, log } = envOf({ contexts: [false, false, false, true] });
  expect(DEVICE_CHECK_TRIES).toBe(3);
  expect(checkDevice(env)).toEqual({
    ok: false,
    webgl2: false,
    shader: false,
    shaderLog: '',
    renderer: '',
  });
  expect(log).toEqual({ made: 3, released: 0, shaders: 0 });
});

test('a context that works on the second or third try is a working device', () => {
  expect(checkDevice(envOf({ contexts: [false, true] }).env).ok).toBe(true);
  expect(checkDevice(envOf({ contexts: ['throws', false, true] }).env).ok).toBe(true);
});

test('a shader that does not compile fails the check, with its log cut to 500 characters', () => {
  const { env, log } = envOf({ shader: { ok: false, log: 'x'.repeat(900) } });
  const result = checkDevice(env);
  expect(result).toMatchObject({
    ok: false,
    webgl2: true,
    shader: false,
    renderer: 'Fake Chip 9000',
  });
  expect(result.shaderLog).toHaveLength(500);
  // The context is released on a failure too.
  expect(log.released).toBe(1);
});

test('a driver that throws on the shader fails the check and still releases the context', () => {
  const { env, log } = envOf({ shader: 'throws' });
  expect(checkDevice(env)).toMatchObject({
    ok: false,
    webgl2: true,
    shader: false,
    shaderLog: 'driver crashed',
  });
  expect(log.released).toBe(1);
});

test('a context that cannot be released does not turn a good device into a bad one', () => {
  const env: DeviceCheckEnv = {
    makeContext: () => ({
      gl: fakeGl(),
      release() {
        throw new Error('gone');
      },
    }),
    shaderWorks: () => ({ ok: true, log: '' }),
  };
  expect(checkDevice(env).ok).toBe(true);
});
