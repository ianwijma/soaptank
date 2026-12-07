import { describe, expect, test } from 'bun:test';
import { DEFAULT_DATABASE_PATH, DEFAULT_HOST, DEFAULT_PORT, readConfig } from '../src/config';

describe('readConfig', () => {
  test('an empty environment gives the defaults', () => {
    expect(readConfig({})).toEqual({
      port: DEFAULT_PORT,
      host: DEFAULT_HOST,
      databasePath: DEFAULT_DATABASE_PATH,
      auth: null,
    });
  });

  test('each variable overrides its default', () => {
    expect(
      readConfig({ PORT: '9000', HOST: '127.0.0.1', DATABASE_PATH: '/data/x.sqlite' }),
    ).toEqual({ port: 9000, host: '127.0.0.1', databasePath: '/data/x.sqlite', auth: null });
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

describe('readConfig: the login', () => {
  const login = {
    SOAPTANK_GAME_ORIGIN: 'https://soaptank.wijma.cloud',
    SOAPTANK_API_ORIGIN: 'https://api-soaptank.wijma.cloud',
    SOAPTANK_DISCORD_CLIENT_ID: '1234',
    SOAPTANK_DISCORD_CLIENT_SECRET: 'a-fake-client-secret',
    SOAPTANK_BAN_HASH_KEY: 'a-test-secret-that-is-at-least-32-characters-long',
    SOAPTANK_OWNER_DISCORD_ID: '98765',
    SOAPTANK_BEHIND_CLOUDFLARE: 'false',
  };

  test('all seven variables together switch the login on', () => {
    expect(readConfig(login).auth).toEqual({
      gameOrigin: 'https://soaptank.wijma.cloud',
      apiOrigin: 'https://api-soaptank.wijma.cloud',
      discordClientId: '1234',
      discordClientSecret: 'a-fake-client-secret',
      secret: 'a-test-secret-that-is-at-least-32-characters-long',
      ownerDiscordId: '98765',
      behindCloudflare: false,
    });
    expect(
      readConfig({ ...login, SOAPTANK_BEHIND_CLOUDFLARE: 'true' }).auth?.behindCloudflare,
    ).toBe(true);
  });

  test('the Cloudflare flag has no default: leaving it out is refused, not guessed', () => {
    const { SOAPTANK_BEHIND_CLOUDFLARE: _flag, ...rest } = login;
    expect(() => readConfig(rest)).toThrow(/SOAPTANK_BEHIND_CLOUDFLARE is missing/);
  });

  test('some of them without the others is refused and the missing ones are named', () => {
    const { SOAPTANK_OWNER_DISCORD_ID: _owner, SOAPTANK_BAN_HASH_KEY: _key, ...rest } = login;
    // (Both are named, in the order of the variables.)
    expect(() => readConfig(rest)).toThrow(
      /SOAPTANK_BAN_HASH_KEY, SOAPTANK_OWNER_DISCORD_ID are missing/,
    );
    expect(() => readConfig({ SOAPTANK_GAME_ORIGIN: login.SOAPTANK_GAME_ORIGIN })).toThrow(
      /SOAPTANK_DISCORD_CLIENT_SECRET/,
    );
  });

  test.each([
    ['SOAPTANK_GAME_ORIGIN', 'soaptank.wijma.cloud'],
    ['SOAPTANK_GAME_ORIGIN', 'https://soaptank.wijma.cloud/'],
    ['SOAPTANK_GAME_ORIGIN', 'https://soaptank.wijma.cloud/play'],
    ['SOAPTANK_GAME_ORIGIN', 'http://soaptank.wijma.cloud'],
    ['SOAPTANK_API_ORIGIN', 'https://*.wijma.cloud'],
    ['SOAPTANK_BAN_HASH_KEY', 'too-short'],
    ['SOAPTANK_OWNER_DISCORD_ID', 'not-a-number'],
    ['SOAPTANK_BEHIND_CLOUDFLARE', 'yes'],
  ])('refuses %s = %p and names the variable', (name, value) => {
    expect(() => readConfig({ ...login, [name]: value })).toThrow(new RegExp(name));
  });

  test('plain http is accepted for a machine of your own only', () => {
    expect(
      readConfig({ ...login, SOAPTANK_GAME_ORIGIN: 'http://localhost:3000' }).auth?.gameOrigin,
    ).toBe('http://localhost:3000');
    expect(
      readConfig({ ...login, SOAPTANK_API_ORIGIN: 'http://127.0.0.1:8080' }).auth?.apiOrigin,
    ).toBe('http://127.0.0.1:8080');
  });
});
