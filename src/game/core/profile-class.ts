import { TIER_COUNT } from './tiers';

/** The profile's maxClass: session value written on upgrade, untouched on downgrade/reset-world. */
export class ProfileClassAllowance {
  value = 1;
  recordUpgrade(level: number) {
    this.value = Math.min(TIER_COUNT, level + 1);
  }
}
