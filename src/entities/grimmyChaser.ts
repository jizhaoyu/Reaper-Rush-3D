export class GrimmyChaser {
  public distance = 7.5; // meters behind Fred (<= 0.9 triggers lethal scythe harvest)
  public readonly minDistance = 0.7;
  public readonly maxDistance = 12.5;
  public readonly catchThreshold = 0.9;
  public warningLevel = 0; // 0..1 danger pulse intensity
  public slashing = false;
  public recoilTimer = 0;

  constructor(private readonly fastRecoveryLevel = 0) {}

  reset(): void {
    this.distance = 7.5;
    this.warningLevel = 0;
    this.slashing = false;
    this.recoilTimer = 0;
  }

  onPlayerStumble(severityScale = 1.0): void {
    const reduction = [1.0, 0.80, 0.60, 0.40][Math.min(3, this.fastRecoveryLevel)];
    const penalty = 3.0 * severityScale * reduction;
    this.distance = Math.max(this.minDistance, this.distance - penalty);
  }

  onBoostPad(): void {
    this.distance = Math.min(this.maxDistance, this.distance + 1.8);
    this.recoilTimer = Math.max(this.recoilTimer, 0.55);
  }

  onStylePushback(meters: number): void {
    if (meters <= 0) return;
    this.distance = Math.min(this.maxDistance, this.distance + meters);
    if (meters >= 0.7) {
      this.recoilTimer = Math.max(this.recoilTimer, 0.50);
    }
  }

  /**
   * Advance Grimmy chase logic. Returns true if Grimmy catches Fred!
   * In limitless Endless Mode, higher tiers tighten Grimmy's relentless pressure.
   */
  update(dt: number, playerStumbling: boolean, playerBoosting: boolean, endlessTier = 1): boolean {
    if (this.recoilTimer > 0) {
      this.recoilTimer = Math.max(0, this.recoilTimer - dt);
    }
    const tierPressure = Math.max(0, endlessTier - 1);
    if (playerStumbling) {
      this.distance -= (1.8 + Math.min(1.6, tierPressure * 0.14)) * dt;
    } else if (playerBoosting) {
      this.distance += 1.45 * dt;
    } else {
      // Clean running builds breathing room while keeping Grimmy ominously lurking in hunting range
      const passiveGain = Math.max(0.10, 0.50 - tierPressure * 0.055);
      const deepCreep = tierPressure >= 3 ? (tierPressure - 2) * 0.065 : 0;
      this.distance += (passiveGain - deepCreep) * dt;
    }

    this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance));
    this.warningLevel = Math.max(0, Math.min(1, (6.2 - this.distance) / 5.3));

    if (this.distance <= this.catchThreshold) {
      this.slashing = true;
      return true;
    }
    return false;
  }
}
