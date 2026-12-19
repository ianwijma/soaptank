import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_APPEAL_URL,
  DEFAULT_DATABASE_PATH,
  DEFAULT_HOST,
  DEFAULT_PORT,
  readConfig,
} from '../src/config';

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
    SOAPTANK_OWNER_DISCORD_ID: '98765',
    SOAPTANK_BEHIND_CLOUDFLARE: 'false',
  };

  test('all six variables together switch the login on, with no ban key (decision 167)', () => {
    expect(readConfig(login).auth).toEqual({
      gameOrigin: 'https://soaptank.wijma.cloud',
      apiOrigin: 'https://api-soaptank.wijma.cloud',
      discordClientId: '1234',
      discordClientSecret: 'a-fake-client-secret',
      ownerDiscordId: '98765',
      behindCloudflare: false,
      appealUrl: DEFAULT_APPEAL_URL,
    });
    expect(
      readConfig({ ...login, SOAPTANK_BEHIND_CLOUDFLARE: 'true' }).auth?.behindCloudflare,
    ).toBe(true);
  });

  test('a leftover SOAPTANK_BAN_HASH_KEY is ignored, whatever it holds, and is not asked for', () => {
    expect(readConfig({ ...login, SOAPTANK_BAN_HASH_KEY: 'too-short' }).auth).toEqual(
      readConfig(login).auth,
    );
    expect(() => readConfig({ ...login })).not.toThrow();
  });

  test('the appeal link is the maintainer’s Discord server unless the variable says otherwise (decision 162)', () => {
    expect(DEFAULT_APPEAL_URL).toBe('https://discord.gg/TVqJdFJNE9');
    expect(readConfig(login).auth?.appealUrl).toBe(DEFAULT_APPEAL_URL);
    expect(
      readConfig({ ...login, SOAPTANK_APPEAL_URL: 'https://discord.gg/other' }).auth?.appealUrl,
    ).toBe('https://discord.gg/other');
    expect(() => readConfig({ ...login, SOAPTANK_APPEAL_URL: 'http://discord.gg/x' })).toThrow(
      /SOAPTANK_APPEAL_URL/,
    );
  });

  test('the Cloudflare flag has no default: leaving it out is refused, not guessed', () => {
    const { SOAPTANK_BEHIND_CLOUDFLARE: _flag, ...rest } = login;
    expect(() => readConfig(rest)).toThrow(/SOAPTANK_BEHIND_CLOUDFLARE is missing/);
  });

  test('the Cloudflare flag alone, without a login, is read and starts no login (decision 197)', () => {
    const none = { SOAPTANK_NO_LOGIN: 'true' };
    for (const value of ['true', 'false']) {
      const config = readConfig({ ...none, SOAPTANK_BEHIND_CLOUDFLARE: value });
      expect(config.auth).toBeNull();
      expect(config.behindCloudflare).toBe(value === 'true');
    }
    expect(readConfig(none).behindCloudflare).toBeUndefined();
    expect(() => readConfig({ ...none, SOAPTANK_BEHIND_CLOUDFLARE: 'yes' })).toThrow(
      /SOAPTANK_BEHIND_CLOUDFLARE must be true or false/,
    );
    // With a login the same value is in both places, and the login keeps its own copy.
    const full = readConfig({ ...login, SOAPTANK_BEHIND_CLOUDFLARE: 'true' });
    expect(full.behindCloudflare).toBe(true);
    expect(full.auth?.behindCloudflare).toBe(true);
  });

  test('some of them without the others is refused and the missing ones are named', () => {
    const { SOAPTANK_OWNER_DISCORD_ID: _owner, SOAPTANK_DISCORD_CLIENT_ID: _id, ...rest } = login;
    // (Both are named, in the order of the variables.)
    expect(() => readConfig(rest)).toThrow(
      /SOAPTANK_DISCORD_CLIENT_ID, SOAPTANK_OWNER_DISCORD_ID are missing/,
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

  describe('a production start (the image sets NODE_ENV=production)', () => {
    const production = { NODE_ENV: 'production' };

    test('without the login it is refused, and every variable is named', () => {
      expect(() => readConfig(production)).toThrow(/production start needs the login/);
      for (const name of Object.keys(login))
        expect(() => readConfig(production)).toThrow(new RegExp(name));
    });

    test('with the login it starts', () => {
      expect(readConfig({ ...production, ...login }).auth).not.toBeNull();
    });

    test('SOAPTANK_NO_LOGIN=true starts it without a login on purpose', () => {
      const config = readConfig({ ...production, SOAPTANK_NO_LOGIN: 'true' });
      expect(config.auth).toBeNull();
    });

    test('the Cloudflare flag alone is no opt-out: it is refused without SOAPTANK_NO_LOGIN (decision 197)', () => {
      expect(() => readConfig({ ...production, SOAPTANK_BEHIND_CLOUDFLARE: 'true' })).toThrow(
        /production start needs the login/,
      );
    });

    test('SOAPTANK_NO_LOGIN=false is the same as leaving it out', () => {
      expect(() => readConfig({ ...production, SOAPTANK_NO_LOGIN: 'false' })).toThrow(
        /production start/,
      );
    });

    test('a half-set login is still refused, whatever the opt-out says', () => {
      expect(() =>
        readConfig({
          ...production,
          SOAPTANK_NO_LOGIN: 'true',
          SOAPTANK_GAME_ORIGIN: login.SOAPTANK_GAME_ORIGIN,
        }),
      ).toThrow(/all of its variables or none/);
    });

    test('the opt-out together with a complete login is a contradiction and is refused', () => {
      expect(() => readConfig({ ...login, SOAPTANK_NO_LOGIN: 'true' })).toThrow(/contradicts/);
    });

    test('the opt-out must be true or false', () => {
      expect(() => readConfig({ SOAPTANK_NO_LOGIN: 'yes' })).toThrow(/SOAPTANK_NO_LOGIN/);
    });

    test('a job, a backup or a restore does not serve, so it needs no login (a restore after a disaster)', () => {
      expect(readConfig(production, { serving: false }).auth).toBeNull();
      // What is set is still checked.
      expect(() =>
        readConfig(
          { ...production, SOAPTANK_GAME_ORIGIN: 'https://x.example' },
          { serving: false },
        ),
      ).toThrow(/all of its variables or none/);
      expect(() => readConfig({ ...production, PORT: 'abc' }, { serving: false })).toThrow(/PORT/);
    });

    test('a development start (no NODE_ENV) still needs nothing', () => {
      expect(readConfig({}).auth).toBeNull();
      expect(readConfig({ NODE_ENV: 'development' }).auth).toBeNull();
    });
  });

  describe('the Cloudflare purge', () => {
    const zone = 'a'.repeat(32);
    const purge = { SOAPTANK_CLOUDFLARE_ZONE_ID: zone, SOAPTANK_CLOUDFLARE_PURGE_TOKEN: 'tok' };

    test('left out: nothing is purged', () => {
      expect(readConfig(login).cachePurge).toBeUndefined();
    });

    test('both variables with the login switch it on', () => {
      expect(readConfig({ ...login, ...purge }).cachePurge).toEqual({ zoneId: zone, token: 'tok' });
    });

    test.each([
      ['the zone alone', { SOAPTANK_CLOUDFLARE_ZONE_ID: zone }],
      ['the token alone', { SOAPTANK_CLOUDFLARE_PURGE_TOKEN: 'tok' }],
    ])('%s is refused', (_, env) => {
      expect(() => readConfig({ ...login, ...env })).toThrow(/together or not at all/);
    });

    test('without the login there is no API origin to name, so it is refused', () => {
      expect(() => readConfig(purge)).toThrow(/SOAPTANK_API_ORIGIN/);
    });

    test('a token that is not a header value is refused at start, and never quoted', () => {
      for (const bad of ['has space', 'line\nbreak', 'ünï']) {
        let message = '';
        try {
          readConfig({ ...login, ...purge, SOAPTANK_CLOUDFLARE_PURGE_TOKEN: bad });
        } catch (error) {
          message = (error as Error).message;
        }
        expect(message, JSON.stringify(bad)).toMatch(/SOAPTANK_CLOUDFLARE_PURGE_TOKEN/);
        expect(message, JSON.stringify(bad)).not.toContain(bad);
      }
    });

    test('a zone id is 32 hex digits, and the token is never in the message', () => {
      const bad = { ...login, ...purge, SOAPTANK_CLOUDFLARE_ZONE_ID: 'not-a-zone' };
      expect(() => readConfig(bad)).toThrow(/zone id/);
      try {
        readConfig(bad);
      } catch (error) {
        expect(String(error)).not.toContain('tok');
      }
    });
  });
});
