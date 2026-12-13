export type WorldId = 'manor' | 'caves' | 'stakes' | 'trials';
export type GameMode = 'adventure' | 'endless';
export type RoofMode = 'open' | 'mixed' | 'vaulted';
export type SkinId = 'classic' | 'pirate' | 'ninja' | 'punk' | 'knight';
export type SkillId = 'doubleJump' | 'shield' | 'safetySpring' | 'magnet' | 'fastRecovery';

export type DeathCause = 'SLICED' | 'CRUSHED' | 'IMPALED' | 'BURNED' | 'FALL';

export type ParkourActionState =
  | 'RUN'
  | 'JUMP'
  | 'DOUBLE_JUMP'
  | 'BIRD_FLAP'
  | 'SLIDE'
  | 'WALL_RUN_L'
  | 'WALL_RUN_R'
  | 'GLIDE'
  | 'STUMBLE'
  | 'DEAD'
  | 'VICTORY';

export type TrapKind =
  | 'sawblade'
  | 'mace'
  | 'spikes'
  | 'falling_ceiling'
  | 'barrel'
  | 'boost_pad'
  | 'jump_pad'
  | 'low_beam'
  | 'flame_vent'
  | 'rolling_boulder'
  | 'stalactite'
  | 'beartrap'
  | 'crossbow'
  | 'glider_gate'
  | 'stumble_crate'
  | 'guillotine'
  | 'wall_spike'
  | 'laser_bar'
  | 'spiked_roller';

export type StumbleKind = 'crate' | 'beam' | 'beartrap' | 'barrel';
export type PowerupKind =
  | 'magnet'
  | 'double_coins'
  | 'fury_dash'
  | 'shield_orb'
  | 'chrono_hourglass'
  | 'ghost_cloak'
  | 'sky_wings'
  | 'shockwave_bomb'
  | 'spring_coil'
  | 'combo_heart'
  | 'ward_bell'
  | 'grip_boots';
export type ConsumableId = 'revive_totem' | 'chrono_charm' | 'rocket_start';
export type ConsumableCounts = Record<ConsumableId, number>;
export type GraphicsQuality = 'high' | 'medium';
export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface UserPreferences {
  bgmVolume: number;        // 0..1, default 0.72
  sfxVolume: number;        // 0..1, default 1.0
  cameraShake: boolean;     // default true
  touchControls: TouchControlsMode; // default 'auto'
  startCountdown: boolean;  // default true
  showFps?: boolean;        // default false
}

export type FloorPattern =
  | 'solid'
  | 'gap_center'
  | 'gap_left'
  | 'gap_right'
  | 'gap_full'
  | 'narrow_center'
  | 'glider_chasm';

export interface TrapPlacement {
  id: string;
  kind: TrapKind;
  /** Local X in [-3.0, +3.0] */
  x: number;
  /** Local Y elevation above track floor (0 = ground) */
  y: number;
  /** Local offset along segment in [0, SEGMENT_LENGTH] */
  zOffset: number;
  /** Movement / cycle phase offset */
  phase: number;
  /** Optional width/radius override */
  span?: number;
  /** Runtime triggered flag (e.g., snapped beartrap, exploded barrel, dropped stalactite) */
  triggered?: boolean;
}

export interface CoinPlacement {
  id: string;
  x: number;
  y: number;
  zOffset: number;
  gold: boolean;
  collected?: boolean;
}

export interface PowerupPlacement {
  id: string;
  kind: PowerupKind;
  x: number;
  y: number;
  zOffset: number;
  collected?: boolean;
}

export interface TrackSegmentSpec {
  index: number;
  world: WorldId;
  zStart: number; // Leading edge (closest to 0, more positive Z)
  length: number; // Standard 24m
  floor: FloorPattern;
  hasLeftWall: boolean;
  hasRightWall: boolean;
  hasRoof: boolean;
  isFinish?: boolean;
  /** Optional monumental Gothic Gatehouse archway marking a set-piece entrance */
  isGatehouse?: boolean;
  /** Optional set-piece title banner shown once when Fred enters this signature zone */
  setPieceTitle?: string;
  traps: TrapPlacement[];
  coins: CoinPlacement[];
  powerups?: PowerupPlacement[];
}

export interface AdventureLevelDef {
  id: string;
  world: WorldId;
  stage: number; // 1..getWorldStageCount(world)
  name: string;
  subtitle: string;
  roofMode: RoofMode;
  lengthMeters: number;
  baseSpeed: number;
  maxSpeed: number;
  seed: number;
  rewardClear: number;
  featuredTraps: TrapKind[];
}

export interface SkillLevels {
  doubleJump: number;
  shield: number;
  safetySpring: number;
  magnet: number;
  fastRecovery: number;
}

export type AchievementId =
  | 'first_clear'
  | 'distance_1000'
  | 'coins_250'
  | 'combo_8'
  | 'near_miss_15'
  | 'endless_500';

export interface RunRecord {
  mode: GameMode;
  world: WorldId;
  stage: number;
  victory: boolean;
  distance: number;
  /** Actual wallet increase, including achievements and respecting the wallet limit. */
  earnedSkullies: number;
  maxCombo: number;
  nearMissCount: number;
  starsEarned: number;
  finishedAt: number;
}

export interface RunArchive {
  totalRuns: number;
  totalDistance: number;
  totalCoins: number;
  totalClears: number;
  totalNearMisses: number;
  bestCombo: number;
  bestEndlessDistance: number;
  unlockedAchievements: AchievementId[];
  recentRuns: RunRecord[];
}

export interface SaveData {
  version: number;
  skullies: number;
  skills: SkillLevels;
  unlockedSkins: SkinId[];
  equippedSkin: SkinId;
  /** Key: `${world}-${stage}`, value: stars 1..3 */
  adventureStars: Record<string, number>;
  /** Highest unlocked stage; getWorldStageCount(world) + 1 means the world is cleared. */
  unlockedStageByWorld: Record<WorldId, number>;
  /** Unlocked endless worlds */
  unlockedEndlessWorlds: WorldId[];
  bestEndlessDistance: Record<WorldId, number>;
  mildMode: boolean;
  muted: boolean;
  graphicsQuality?: GraphicsQuality;
  preferences?: UserPreferences;
  consumables?: ConsumableCounts;
  /** Lifetime statistics begin when this archive is introduced; older progress stays untouched. */
  runArchive?: RunArchive;
  dailyChallenges?: import('./dailyChallenge').DailyChallengeSave;
  /** Optional visual choices; legacy saves keep the classic scenery. */
  sceneryByWorld?: Partial<Record<WorldId, string>>;
  reducedScenery?: boolean;
  /** Optional last played target for smart Quick-Play resume (v1 backward compatible) */
  lastPlayed?: {
    mode: GameMode;
    world: WorldId;
    stage: number;
  };
}

export interface RunSummary {
  mode: GameMode;
  world: WorldId;
  stage: number;
  victory: boolean;
  deathCause: DeathCause | null;
  deathByReaper: boolean;
  distance: number;
  skulliesCollected: number;
  bonusSkullies: number;
  starsEarned: number;
  isNewBest: boolean;
  maxCombo?: number;
  nearMissCount?: number;
  runStumbles?: number;
  bountyLabel?: string;
  bountyCompleted?: boolean;
  killerTrap?: TrapKind;
  /** A local obstacle checkpoint is available for unscored, repeatable practice. */
  canPracticeFailure?: boolean;
  previousBestEndless?: number;
  goldCoinsHit?: number;
  silverCoinsHit?: number;
  revivedCount?: number;
  achievementBonus?: number;
  /** Actual wallet increase from this settlement, after applying the wallet limit. */
  walletCredit?: number;
  newAchievements?: AchievementId[];
  /** Adventure coins that can be collected before the finish line. */
  coinsAvailable?: number;
  dailyChallenge?: import('./dailyChallenge').DailyChallengeSettlement;
}

export interface PlayerInputFrame {
  moveX: number; // -1..+1
  jumpPressed: boolean; // edge trigger
  jumpHeld: boolean;
  slidePressed: boolean; // edge trigger
  slideHeld: boolean;
}
