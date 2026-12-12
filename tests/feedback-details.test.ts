import { describe, expect, test } from 'bun:test';
import { buildFeedbackDetails, type FeedbackDetailsInput } from '../src/game/core/feedback-details';

const full: FeedbackDetailsInput = {
  build: {
    version: '0.1.1',
    commit: 'abc1234def',
    buildTime: '2026-12-12T10:00:00.000Z',
    release: false,
    previewPr: 412,
  },
  page: { address: 'https://soaptank.net/', area: 'game' },
  device: {
    browser: 'Chrome',
    browserVersion: '130',
    platform: 'Linux',
    touch: false,
    installed: true,
    language: 'en-US',
  },
  screen: {
    windowWidth: 1200,
    windowHeight: 800,
    screenWidth: 1920,
    screenHeight: 1080,
    pixelRatio: 2,
    orientation: 'landscape',
    phone: false,
    drawSize: 550,
  },
  graphics: { renderer: 'ANGLE (Mesa)', contextLostCount: 1 },
  input: { device: 'gamepad', gamepadName: 'Pad 1' },
  settings: {
    drawSize: null,
    soundVolume: 0.5,
    musicVolume: 0.25,
    shake: true,
    efficient: false,
    swapSticks: false,
    aimAssist: true,
    bindings: { h1: 'KeyW', h2: 'KeyS', g1: 'Pad0' },
  },
  tank: { code: 'abc', tier: 3, health: 120, speed: 2.5, reward: 40 },
  run: {
    mode: 'play',
    level: 4,
    growth: 12,
    health: 90,
    field: 2,
    mapPosition: { x: 1, y: 3 },
    fieldsCleared: 5,
    kills: 33,
    frames: 9000,
    seed: 777,
    paused: false,
  },
  profile: { slot: 1, formatVersion: 7 },
};

const listed: Record<string, string[]> = {
  '': [
    'build',
    'page',
    'device',
    'screen',
    'graphics',
    'input',
    'settings',
    'tank',
    'run',
    'profile',
  ],
  build: ['version', 'commit', 'buildTime', 'release', 'previewPr'],
  page: ['address', 'area'],
  device: ['browser', 'browserVersion', 'platform', 'touch', 'installed', 'language'],
  screen: [
    'windowWidth',
    'windowHeight',
    'screenWidth',
    'screenHeight',
    'pixelRatio',
    'orientation',
    'phone',
    'drawSize',
  ],
  graphics: ['renderer', 'contextLostCount'],
  input: ['device', 'gamepadName'],
  settings: [
    'drawSize',
    'soundVolume',
    'musicVolume',
    'shake',
    'efficient',
    'swapSticks',
    'aimAssist',
    'bindings',
  ],
  tank: ['code', 'tier', 'health', 'speed', 'reward'],
  run: [
    'mode',
    'level',
    'growth',
    'health',
    'field',
    'mapPosition',
    'fieldsCleared',
    'kills',
    'frames',
    'seed',
    'paused',
  ],
  profile: ['slot', 'formatVersion'],
};

describe('buildFeedbackDetails', () => {
  test('a full input maps to the grouped output', () => {
    expect(buildFeedbackDetails(full)).toEqual(full);
  });

  test('missing groups and fields are absent, not defaulted', () => {
    const out = buildFeedbackDetails({
      build: { version: '0.1.1' },
      device: { language: 'nl' },
      run: { kills: 0 },
    });
    expect(out).toEqual({
      build: { version: '0.1.1' },
      device: { language: 'nl' },
      run: { kills: 0 },
    });
    expect(Object.keys(out)).toEqual(['build', 'device', 'run']);
  });

  test('undefined fields are left out', () => {
    const out = buildFeedbackDetails({
      build: { version: '1', commit: undefined },
      tank: { code: undefined, tier: 2 },
    });
    expect('commit' in out.build).toBe(false);
    expect(out.tank).toEqual({ tier: 2 });
  });

  test('build values pass through', () => {
    const out = buildFeedbackDetails({ build: full.build });
    expect(out.build).toEqual(full.build);
  });

  test('output is JSON-serialisable and has no keys outside the plan list', () => {
    const noisy = {
      ...full,
      name: 'Ian',
      email: 'x@y.z',
      build: { ...full.build, ip: '1.2.3.4' },
      device: { ...full.device, accountId: 'acc-1' },
      settings: { ...full.settings, bindings: { ...full.settings!.bindings, name: 'Ian' } },
      run: { ...full.run, playerName: 'Ian', mapPosition: { x: 1, y: 3, z: 9 } },
    } as FeedbackDetailsInput;
    const out = buildFeedbackDetails(noisy);
    expect(JSON.parse(JSON.stringify(out))).toEqual(out);
    expect(Object.keys(out).every((key) => listed[''].includes(key))).toBe(true);
    for (const group of Object.keys(out) as (keyof typeof out)[]) {
      for (const key of Object.keys(out[group] as object)) {
        expect(listed[group]).toContain(key);
      }
    }
    expect(out.settings?.bindings).toEqual({ h1: 'KeyW', h2: 'KeyS', g1: 'Pad0' });
    expect(out.run?.mapPosition).toEqual({ x: 1, y: 3 });
  });

  test('the page address keeps no query, fragment or login part', () => {
    const addressOf = (address: string) =>
      buildFeedbackDetails({ build: { version: '1' }, page: { address } }).page?.address;
    expect(addressOf('https://soaptank.net/?email=player@example.com#private-note')).toBe(
      'https://soaptank.net/',
    );
    expect(addressOf('https://soaptank.net/workshop?tier=3&name=Ian')).toBe(
      'https://soaptank.net/workshop',
    );
    expect(addressOf('https://soaptank.net/#private-note')).toBe('https://soaptank.net/');
    expect(addressOf('https://ian:secret@soaptank.net/play')).toBe('https://soaptank.net/play');
    expect(addressOf('/?email=player@example.com#private-note')).toBe('/');
    expect(addressOf('/workshop#x?y')).toBe('/workshop');
    expect(addressOf('/workshop?tier=3&name=Ian#top')).toBe('/workshop');
    expect(addressOf('/play#x')).toBe('/play');
    // Scheme-relative, backslash and unparseable forms: no login, query or fragment survive.
    expect(addressOf('//ian:secret@soaptank.net/play')).toBe('');
    expect(addressOf('//ian:secret@soaptank.net/play?a=1#b')).toBe('');
    expect(addressOf('/\\ian:secret@soaptank.net/play')).toBe('');
    expect(addressOf('ian:secret@soaptank.net/play?a=1#b')).toBe('');
    expect(addressOf('not a url ?a=1#b')).toBe('');
    expect(addressOf('')).toBe('');
    const out = buildFeedbackDetails({
      build: { version: '1' },
      page: { address: 'https://soaptank.net/?email=player@example.com#note', area: 'menu' },
    });
    expect(JSON.stringify(out)).not.toContain('example.com');
    expect(JSON.stringify(out)).not.toContain('note');
  });

  test('the files left out keep a known file and reason only, and those two fields (decision 130)', () => {
    const out = buildFeedbackDetails({
      build: { version: '1' },
      files: {
        leftOut: [
          { file: 'screenshot', reason: 'too-large' },
          { file: 'run', reason: 'none', note: 'Ian' },
          { file: 'name', reason: 'none' },
          { file: 'profile', reason: 'lost' },
          null,
        ] as never,
      },
    });
    expect(out.files).toEqual({
      leftOut: [
        { file: 'screenshot', reason: 'too-large' },
        { file: 'run', reason: 'none' },
      ],
    });
    expect(buildFeedbackDetails({ build: { version: '1' }, files: { leftOut: [] } }).files).toEqual(
      {
        leftOut: [],
      },
    );
    expect(
      buildFeedbackDetails({ build: { version: '1' }, files: { leftOut: 'x' as never } }).files,
    ).toEqual({ leftOut: [] });
  });

  test('the input is not changed', () => {
    const copy = JSON.parse(JSON.stringify(full)) as FeedbackDetailsInput;
    buildFeedbackDetails(full);
    expect(full).toEqual(copy);
  });
});
