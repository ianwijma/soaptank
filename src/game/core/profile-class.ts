import { classLimitForLevel } from './tiers';

/** The profile's maxClass: session value written on upgrade, untouched on downgrade/reset-world. */
export class ProfileClassAllowance {
  value = 1;
  recordUpgrade(level: number, firstBossBeaten: boolean) {
    this.value = classLimitForLevel(level, firstBossBeaten);
  }
}
