import { describe, expect, test } from 'bun:test';
import { DEFAULT_DATABASE_PATH, DEFAULT_HOST, DEFAULT_PORT, readConfig } from '../src/config';

describe('readConfig', () => {
  test('an empty environment gives the defaults', () => {
    expect(readConfig({})).toEqual({
      port: DEFAULT_PORT,
      host: DEFAULT_HOST,
      databasePath: DEFAULT_DATABASE_PATH,
    });
  });

  test('each variable overrides its default', () => {
    expect(
      readConfig({ PORT: '9000', HOST: '127.0.0.1', DATABASE_PATH: '/data/x.sqlite' }),
    ).toEqual({ port: 9000, host: '127.0.0.1', databasePath: '/data/x.sqlite' });
  });

  test('a blank variable counts as not set', () => {
    expect(readConfig({ PORT: '  ', HOST: '', DATABASE_PATH: ' ' })).toEqual(readConfig({}));
  });

  test.each(['0', '65536', '-1', '80.5', 'abc', '1e3', '080808080'])(
    'refuses the port %p and names the variable',
    (port) => {
      expect(() => readConfig({ PORT: port })).toThrow(/PORT/);
    },
  );

  test('the ends of the port range are accepted', () => {
    expect(readConfig({ PORT: '1' }).port).toBe(1);
    expect(readConfig({ PORT: '65535' }).port).toBe(65535);
  });
});
