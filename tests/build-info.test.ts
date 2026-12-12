import { describe, expect, test } from 'bun:test';
import { buildInfo, buildValue, parsePreviewPr } from '../src/components/build-info';

describe('buildValue', () => {
  test('empty or missing is undefined', () => {
    expect(buildValue(undefined)).toBeUndefined();
    expect(buildValue('')).toBeUndefined();
    expect(buildValue('  ')).toBeUndefined();
  });
  test('a value is trimmed', () => {
    expect(buildValue(' abc ')).toBe('abc');
  });
});

describe('parsePreviewPr', () => {
  test('a whole positive number parses', () => {
    expect(parsePreviewPr('412')).toBe(412);
  });
  test('empty, zero and junk are not a preview', () => {
    expect(parsePreviewPr('')).toBeUndefined();
    expect(parsePreviewPr(undefined)).toBeUndefined();
    expect(parsePreviewPr('0')).toBeUndefined();
    expect(parsePreviewPr('pr-4')).toBeUndefined();
    expect(parsePreviewPr('-3')).toBeUndefined();
    expect(parsePreviewPr('4.5')).toBeUndefined();
  });
  test('a number too large to be exact is not a preview', () => {
    expect(parsePreviewPr('9007199254740991')).toBe(9007199254740991);
    expect(parsePreviewPr('9007199254740992')).toBeUndefined();
    expect(parsePreviewPr('9007199254740993')).toBeUndefined();
    expect(parsePreviewPr('1'.repeat(400))).toBeUndefined();
  });
});

describe('buildInfo', () => {
  test('reads the inlined values, falling back to none', () => {
    const keys = [
      'NEXT_PUBLIC_APP_VERSION',
      'NEXT_PUBLIC_BUILD_COMMIT',
      'NEXT_PUBLIC_BUILD_TIME',
      'NEXT_PUBLIC_BUILD_RELEASE',
      'NEXT_PUBLIC_BUILD_PREVIEW_PR',
    ] as const;
    const saved = keys.map((key) => process.env[key]);
    try {
      for (const key of keys) delete process.env[key];
      expect(buildInfo()).toEqual({
        version: '0.0.0',
        commit: undefined,
        buildTime: undefined,
        release: false,
        previewPr: undefined,
      });
      process.env.NEXT_PUBLIC_APP_VERSION = '0.1.1';
      process.env.NEXT_PUBLIC_BUILD_COMMIT = 'abc';
      process.env.NEXT_PUBLIC_BUILD_TIME = '2026-12-12T10:00:00.000Z';
      process.env.NEXT_PUBLIC_BUILD_RELEASE = '1';
      process.env.NEXT_PUBLIC_BUILD_PREVIEW_PR = '7';
      expect(buildInfo()).toEqual({
        version: '0.1.1',
        commit: 'abc',
        buildTime: '2026-12-12T10:00:00.000Z',
        release: true,
        previewPr: 7,
      });
    } finally {
      keys.forEach((key, i) => {
        if (saved[i] === undefined) delete process.env[key];
        else process.env[key] = saved[i];
      });
    }
  });
});
