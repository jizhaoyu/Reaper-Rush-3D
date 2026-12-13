export type StyleTrickKind = 'near_miss' | 'wall_chain' | 'slide_under' | 'vault_over' | 'spring_vault';

export interface StyleTrickReward {
  kind: StyleTrickKind;
  label: string;
  comboCount: number;
  multiplier: number;
  bonusSkullies: number;
  tierUp: boolean;
  pushbackMeters: number;
}

const COMBO_FRESH_WINDOW = 5.5;

const TIERS: { minCount: number; mult: number; pushback: number }[] = [
  { minCount: 0, mult: 1.0, pushback: 0 },
  { minCount: 1, mult: 1.2, pushback: 0.45 },
  { minCount: 3, mult: 1.5, pushback: 0.9 },
  { minCount: 5, mult: 2.0, pushback: 1.25 },
  { minCount: 8, mult: 3.0, pushback: 1.65 },
];

/**
 * Pure deterministic Style Combo & Near-Miss tracker (zero DOM/Three.js coupling).
 * Chains Near-Miss dodges, high-wall L<->R wall chains, and low-beam slides into
 * rising Skully multipliers (up to x3.0) + Grimmy knockback pulses — never slows time!
 */
export class StyleComboTracker {
  public comboCount = 0;
  public multiplier = 1.0;
  public freshness = 0; // remaining seconds before combo expires (0..COMBO_FRESH_WINDOW)
  public maxComboInRun = 0;
  public nearMissCount = 0;
  public lastTrickLabel = '';
  public lastTrickTimer = 0;
  public lastTrickKind: StyleTrickKind | null = null;
  private lastRewardTime = -1;
  private elapsed = 0;

  reset(): void {
    this.comboCount = 0;
    this.multiplier = 1.0;
    this.freshness = 0;
    this.maxComboInRun = 0;
    this.nearMissCount = 0;
    this.lastTrickLabel = '';
    this.lastTrickTimer = 0;
    this.lastTrickKind = null;
    this.lastRewardTime = -1;
    this.elapsed = 0;
  }

  getFreshnessRatio(): number {
    return Math.max(0, Math.min(1, this.freshness / COMBO_FRESH_WINDOW));
  }

  registerTrick(kind: StyleTrickKind, customLabel?: string): StyleTrickReward {
    const prevTierIdx = this.resolveTierIndex(this.comboCount);
    this.comboCount++;
    if (kind === 'near_miss') {
      this.nearMissCount++;
    }
    this.freshness = COMBO_FRESH_WINDOW;
    if (this.comboCount > this.maxComboInRun) {
      this.maxComboInRun = this.comboCount;
    }

    const nextTierIdx = this.resolveTierIndex(this.comboCount);
    const tier = TIERS[nextTierIdx];
    this.multiplier = tier.mult;
    const tierUp = nextTierIdx > prevTierIdx;

    const rapidChain = this.lastRewardTime >= 0 && this.elapsed - this.lastRewardTime <= 1.65;
    this.lastRewardTime = this.elapsed;

    const baseBonus = kind === 'near_miss' ? 3 : kind === 'vault_over' ? 3 : kind === 'wall_chain' ? 2 : kind === 'spring_vault' ? 2 : 2;
    const rapidBonus = rapidChain && this.comboCount >= 2 ? 1 : 0;
    const bonusSkullies = Math.round((baseBonus + rapidBonus) * this.multiplier);
    const label =
      customLabel ??
      (kind === 'near_miss'
        ? '⚡ 极限擦肩'
        : kind === 'wall_chain'
        ? '🧗 飞檐连蹬'
        : kind === 'spring_vault'
        ? '🚀 弹簧飞跃'
        : kind === 'vault_over'
        ? '🦘 凌空越梁'
        : '💨 贴地钻梁');

    this.lastTrickKind = kind;
    this.lastTrickLabel = `${label} +${bonusSkullies}💀`;
    this.lastTrickTimer = 1.5;

    const steadyPushback = kind === 'near_miss' ? 0.40 : 0.25;

    return {
      kind,
      label: this.lastTrickLabel,
      comboCount: this.comboCount,
      multiplier: this.multiplier,
      bonusSkullies,
      tierUp,
      pushbackMeters: tierUp ? tier.pushback : steadyPushback,
    };
  }

  scaleCoinReward(baseSkullies: number): number {
    return Math.max(1, Math.round(baseSkullies * this.multiplier));
  }

  onStumble(protectCombo = false): void {
    if (protectCombo) return;
    this.comboCount = 0;
    this.multiplier = 1.0;
    this.freshness = 0;
    this.lastTrickLabel = '';
    this.lastTrickTimer = 0;
    this.lastTrickKind = null;
  }

  update(dt: number, protectCombo = false): void {
    this.elapsed += dt;
    if (this.lastTrickTimer > 0) {
      this.lastTrickTimer = Math.max(0, this.lastTrickTimer - dt);
    }
    // The heart only freezes combo decay. Rapid-chain bonuses and popups still use real time.
    if (this.comboCount <= 0 || protectCombo) return;
    this.freshness = Math.max(0, this.freshness - dt);
    if (this.freshness <= 0) {
      this.comboCount = 0;
      this.multiplier = 1.0;
    }
  }

  private resolveTierIndex(count: number): number {
    let idx = 0;
    for (let i = 0; i < TIERS.length; i++) {
      if (count >= TIERS[i].minCount) idx = i;
    }
    return idx;
  }
}
