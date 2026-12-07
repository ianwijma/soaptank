import type { TankDesign } from './types';
import { partById } from '../data/catalog';

/** Sort each category, abbreviate3+ distinct types, retain failed substr trims. */
export function upgradeWeaponSummary(tank: TankDesign, category: 2 | 3 | 5) {
  const counts = new Map<number, number>();
  for (const part of tank.parts)
    if (Math.floor(part.type / 1000) === category)
      counts.set(part.type, (counts.get(part.type) ?? 0) + 1);
  if (!counts.size) return 'N/A';
  return [...counts]
    .sort(([a], [b]) => a - b)
    .map(([id, count]) => {
      const part = partById(id);
      const name = counts.size > 2 ? part?.shortName : count === 1 ? part?.name : part?.pluralName;
      return `${count} ${name ?? ''}, `;
    })
    .join('');
}

/**
 * One weapon line of the new upgrade screen, named in full however many kinds there are (the old
 * screen shortened them at three; this one has room): "1 Mega Cannon, 2 Rocket Launchers", "N/A".
 */
export function upgradeWeaponLine(tank: TankDesign, category: 2 | 3 | 5) {
  const counts = new Map<number, number>();
  for (const part of tank.parts)
    if (Math.floor(part.type / 1000) === category)
      counts.set(part.type, (counts.get(part.type) ?? 0) + 1);
  if (!counts.size) return 'N/A';
  return [...counts]
    .sort(([a], [b]) => a - b)
    .map(([id, count]) => {
      const part = partById(id);
      return `${count} ${(count === 1 ? part?.name : part?.pluralName) ?? ''}`;
    })
    .join(', ');
}
