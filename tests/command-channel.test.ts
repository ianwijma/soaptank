import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';

// The browser changes rule state through World.command only, so that a step's record is whole.
const source = `${import.meta.dir}/../src`;
const folders = ['components', 'game/services'];

const forbidden = [
  // Method names only a World has.
  /\.(cycleMap|cycleLock|stopPrimaryFire|getOffers|placeUpgrade|selectUpgrade|editPlayer|finishUpgrade|closeSecondaryHelp|continueAfterWin)\b/,
  // Other objects pause and resume too, so these go by the names a World is held under.
  /\b(world|next|target)\??\.(pause|resume)\b/,
  /\.(offers|avatarLibrary|secondaryHelpSeen)\s*=(?!=)/,
];

const bypasses = (text: string) => forbidden.some((pattern) => pattern.test(text));

test('the scan recognizes a bypass', () => {
  for (const line of [
    'world.pause();',
    'context.world?.resume();',
    'target.finishUpgrade();',
    'world.offers = [];',
    'next.secondaryHelpSeen = true;',
  ])
    expect(bypasses(line)).toBe(true);
  for (const line of [
    "world.command({ type: 'pause' });",
    'stage.background.resume();',
    'menu.setupOffers(classId, world.offers);',
  ])
    expect(bypasses(line)).toBe(false);
});

test('components and services reach the World through commands', () => {
  const found = folders.flatMap((folder) =>
    (readdirSync(`${source}/${folder}`, { recursive: true }) as string[])
      .filter((name) => /\.tsx?$/.test(name))
      .flatMap((name) =>
        readFileSync(`${source}/${folder}/${name}`, 'utf8')
          .split('\n')
          .flatMap((line, index) =>
            bypasses(line) ? [`${folder}/${name}:${index + 1}: ${line.trim()}`] : [],
          ),
      ),
  );
  expect(found).toEqual([]);
});
