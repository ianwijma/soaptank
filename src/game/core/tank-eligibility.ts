import type { TankDesign } from './types';
import { costs, gunBudget } from '../data/catalog';
import { partUnlocked } from './part-unlocks';
import { classLimitForLevel, firstBossBeatenForLevel, MAX_LEVEL, PLAYER_MAX_CLASS } from './tiers';

export interface TankLoadProfile {
  level: number;
  /** Creator cap and legacy readout fallback; avatar selection derives its cap from level. */
  maxClass: number;
  /** Stored maxClass, distinct from the current-level validation limit. */
  profileMaxClass?: number;
  /** When present, this is the profile's authoritative weapon/module unlock list. */
  unlockedParts?: readonly number[];
  /** Whether the first boss is beaten. Absent: only a level above 6 counts as beaten. */
  firstBossBeaten?: boolean;
}
/** Whether the profile has all the parts for the tank, with the normal reason labels. */
export function tankLoadEligibility(tank: TankDesign, profile: TankLoadProfile) {
  const baseBudget = gunBudget(tank.classId, tank.avatar ? profile.level : MAX_LEVEL),
    budget = tank.avatar ? baseBudget : Math.floor(baseBudget * 1.5),
    classLimit = tank.avatar
      ? classLimitForLevel(
          profile.level,
          profile.firstBossBeaten ?? firstBossBeatenForLevel(profile.level),
        )
      : PLAYER_MAX_CLASS,
    overGunPoints = costs(tank.parts).gp > budget,
    overClass = tank.classId > classLimit,
    missingParts = tank.parts.some((p) => {
      if (p.type >= 1000 && p.type <= 1999) return false;
      return !partUnlocked(p.type, profile.level, profile.unlockedParts);
    });
  return {
    budget,
    classLimit,
    overGunPoints,
    overClass,
    missingParts,
    capacityLabel: [
      overGunPoints ? 'Gun Points' : '',
      tank.classId > (profile.profileMaxClass ?? profile.maxClass) ? 'Class' : '',
    ]
      .filter(Boolean)
      .join(', '),
  };
}
