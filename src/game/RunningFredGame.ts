import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { FixedStepGameLoop } from '../core/gameLoop';
import { RunRoute } from '../core/runRoute';
import { calculateStarRating, countAdventureCoins, getAdventureFinishDistance, getRatedCoins } from '../core/starRating';
import { PracticeCourse, PRACTICE_LENGTH } from '../player/practiceCourse';
import { FailurePracticeHistory, FailurePracticeSession, captureFailureCheckpoint, restoreFailureTraps } from '../player/failurePractice';
import { DAILY_SKILLS, createSeededRandom, getDailyChallenge, recordDailyChallengeResult, type DailyChallengeDescriptor } from '../core/dailyChallenge';
import type { DailyChallengeScore } from '../core/dailyChallenge';
import { captureDailyBest, getDailyPace, type DailyPaceView } from '../core/dailyPace';
import { getInputHint, getPracticeCompleteHint, getPracticeHint, type InputSource } from '../player/inputHints';
import {
  DEFAULT_CONSUMABLES,
  DEFAULT_USER_PREFERENCES,
  ENDLESS_SPEED_PROFILE,
  PHYSICS,
  PLAYER_MAX_X,
  POWERUP_META,
  TRACK_HALF_WIDTH,
  TRACK_LANES,
  WORLD_META,
  getWorldStageCount,
} from '../core/constants';
import { consumePocketItem, loadSaveData, persistSaveData, recordRunResult } from '../core/storage';
import type {
  ConsumableId,
  DeathCause,
  GameMode,
  GraphicsQuality,
  RunSummary,
  SaveData,
  SkillLevels,
  SkinId,
  TrapKind,
  UserPreferences,
  WorldId,
} from '../core/types';
import { ModelLibrary, type ModelKey } from '../assets/modelLoader';
import { createProceduralTextures, disposeProceduralTextures, type ProceduralTexturePack } from '../assets/textures';
import { InputController } from '../player/inputController';
import { ParkourPhysics } from '../player/parkourPhysics';
import { FredAvatar } from '../player/fredAvatar';
import { StyleComboTracker, type StyleTrickReward } from '../player/styleCombo';
import { GrimmyChaser } from '../entities/grimmyChaser';
import { GrimmyVisual } from '../entities/grimmyVisual';
import { DeathSystem } from '../entities/deathSystem';
import { ParkourFx } from '../entities/parkourFx';
import { ReaperWaveManager } from '../entities/reaperWave';
import { AmbientWorldFx } from '../entities/ambientWorldFx';
import { getAdventureLevel } from '../world/levelBlueprints';
import { TrackGenerator, hasFloorAtPosition } from '../world/trackGenerator';
import { TrackRenderer } from '../world/trackRenderer';
import { getSceneryForWorld, getSceneryTheme, type SceneryId } from '../world/sceneryCatalog';
import { SoundEngine } from '../audio/soundEngine';

export type AppScreenState = 'MENU' | 'SHOP' | 'LEVELS' | 'PLAYING' | 'PAUSED' | 'DEAD' | 'VICTORY';

export interface HudDangerCue {
  label: string;
  laneX: number;
  dist: number;
  urgency: number;
}

const HAZARD_RADAR_LABELS: Partial<Record<TrapKind, string>> = {
  guillotine: '断头铡刀',
  rolling_boulder: '滚石巨岩',
  crossbow: '城墙连弩',
  laser_bar: '魔能激光',
  spiked_roller: '尖刺滚筒',
  falling_ceiling: '塌顶重锤',
  flame_vent: '喷火地柱',
  spikes: '地刺陷阱',
  low_beam: '低矮横梁',
  sawblade: '旋转圆锯',
  mace: '巨型摆锤',
  stalactite: '坠落钟乳',
  wall_spike: '绝壁墙刺',
};

export interface HudSnapshot {
  dailyDate?: string;
  dailyPace?: DailyPaceView;
  inputSource?: InputSource;
  inputHint?: string;
  practice?: boolean;
  practiceHint?: string;
  practiceProgress?: string;
  practiceComplete?: boolean;
  failurePractice?: boolean;
  screen: AppScreenState;
  mode: GameMode;
  world: WorldId;
  stage: number;
  levelName: string;
  distance: number;
  targetDistance: number;
  speed: number;
  speedCap?: number;
  runSkullies: number;
  runCoinsHit?: number;
  totalCoinsSpawnedInRun?: number;
  runStumbles?: number;
  totalSkullies: number;
  shieldCharges: number;
  springsRemaining: number;
  grimmyDistance: number;
  grimmyWarning: number;
  gliding: boolean;
  boosting: boolean;
  furyDash: boolean;
  magnetOrbSec: number;
  doubleCoinsSec: number;
  furyDashSec: number;
  mildMode: boolean;
  muted: boolean;
  graphicsQuality: GraphicsQuality;
  fps: number;
  showFps?: boolean;
  action: string;
  wallStaminaRatio: number;
  wallChainCount: number;
  wallMaxChains: number;
  comboCount: number;
  comboMultiplier: number;
  comboFreshness: number;
  lastTrickLabel: string;
  bountyLabel: string;
  bountyDone: boolean;
  countdownSec?: number;
  contextualHint?: string;
  hazardCue?: HudDangerCue | null;
  endlessMilestone?: string;
  shieldRechargeProgress?: number;
  endlessTier?: number;
  chronoOrbSec?: number;
  ghostCloakSec?: number;
  skyWingsSec?: number;
  comboHeartSec?: number;
  wardBellSec?: number;
  gripBootsSec?: number;
  reviveTotems?: number;
  chronoCharms?: number;
  rocketStarts?: number;
  reviveUsedInRun?: boolean;
  grimmyWavePhase?: 'IDLE' | 'TELEGRAPH' | 'ACTIVE';
  grimmyWaveLaneX?: number;
  grimmyRecoiling?: boolean;
}

export interface GameUIHooks {
  isModalInteraction?: () => boolean;
  onHudUpdate: (snap: HudSnapshot) => void;
  onScreenChange: (screen: AppScreenState) => void;
  onRunFinished: (summary: RunSummary) => void;
  onToast: (message: string, accent?: 'gold' | 'cyan' | 'red' | 'green') => void;
  onFloatingPopup?: (xPct: number, yPct: number, text: string, accent?: 'gold' | 'cyan' | 'red' | 'green') => void;
  onSaveChanged: (save: SaveData) => void;
}

export class RunningFredGame {
  public save: SaveData;
  public screen: AppScreenState = 'MENU';
  public readonly sound = new SoundEngine();

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.PointLight;

  private readonly models = new ModelLibrary();
  private readonly runRoute = new RunRoute();
  private initialized = false;
  private trackReady = false;
  private trackLoading: Promise<void> | null = null;
  private practice: PracticeCourse | null = null;
  private failurePractice: FailurePracticeSession | null = null;
  private pendingFailurePractice: FailurePracticeSession | null = null;
  private readonly failureHistory = new FailurePracticeHistory();
  private failureReturn: { mode: GameMode; world: WorldId; stage: number; daily: DailyChallengeDescriptor | null } | null = null;
  private activeDaily: DailyChallengeDescriptor | null = null;
  private dailyBestAtStart: Readonly<DailyChallengeScore> | null = null;
  private dailyDistancePassed = false;
  private practiceSegmentIndex = 0;
  private readonly textures: ProceduralTexturePack;
  private readonly trackRenderer: TrackRenderer;
  private readonly deathSystem = new DeathSystem();
  private readonly parkourFx = new ParkourFx();
  private readonly reaperWave = new ReaperWaveManager();
  private readonly ambientWorldFx = new AmbientWorldFx();
  private readonly styleCombo = new StyleComboTracker();
  private readonly tmpProjVec = new THREE.Vector3();
  private readonly deathOriginVec = new THREE.Vector3();
  private readonly dirLightOffset = new THREE.Vector3(18, 22, 14);
  private readonly dirLightFwd = new THREE.Vector3();
  private readonly dirLightRight = new THREE.Vector3();
  private readonly dirLightUp = new THREE.Vector3();
  private readonly tmpWorldUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpShadowTarget = new THREE.Vector3();
  private readonly tmpShadowBox = new THREE.Box3();
  private showcaseShadowFrustum = false;
  private wallFxCooldown = 0;
  private footstepTimer = 0;
  private prevStridePhase = -1;
  private footstepToggle: -1 | 1 = -1;
  private wallScrapeSfxCooldown = 0;
  private slideFrictionSfxCooldown = 0;
  private coinStreakCount = 0;
  private coinStreakResetTimer = 0;
  private fovPunch = 0;
  private introTauntTimer = 0;
  private bossFlyoverTimer = 0;
  private bossFlyoverTriggered = false;
  private grimmyFlybyTimer = 0;
  private grimmyFlybyCooldown = 14.0;
  private grimmyFlybySide: -1 | 1 = 1;
  private grimmyCloseWarnCooldown = 0;
  private readonly showcaseGroup = new THREE.Group();
  private readonly nightSkyGroup = new THREE.Group();
  private skyDomeMat: THREE.MeshBasicMaterial | null = null;
  private skyMoonMesh: THREE.Mesh | null = null;
  private skyHaloMesh: THREE.Mesh | null = null;
  private skyHaloOuterMesh: THREE.Mesh | null = null;
  private skyCloudMats: THREE.MeshBasicMaterial[] = [];
  private readonly skyClouds: {
    mesh: THREE.Mesh;
    speed: number;
    baseY: number;
    phase: number;
    rangeX: number;
  }[] = [];
  private skyStarsMat: THREE.PointsMaterial | null = null;
  private readonly skyTexCache: Record<string, THREE.CanvasTexture> = {};
  private activeScenery: SceneryId = 'original';
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly ownedTexs: THREE.Texture[] = [];
  private readonly showcaseRimLight = new THREE.PointLight(0x7bbaff, 16.0, 16, 1.5);
  private readonly showcaseWarmRimLight = new THREE.PointLight(0xff8432, 12.5, 13, 1.5);
  private readonly showcaseTorches: THREE.Object3D[] = [];
  private readonly showcaseBraziers: {
    outer: THREE.Mesh;
    inner: THREE.Mesh;
    phase: number;
  }[] = [];
  private readonly showcaseBanners: {
    mesh: THREE.Mesh;
    phase: number;
  }[] = [];
  private announcedSegments = new Set<number>();
  private smoothRoofBlend = 0;
  private camInitialized = false;
  private camSmoothX = 0;
  private camSmoothY = 3.85;
  private camSmoothZOffset = 7.25;
  private camSlideDip = 0;
  private camSmoothLookX = 0;
  private camSmoothLookY = 1.65;
  private camSmoothRoll = 0;

  private fredAvatar!: FredAvatar;
  private grimmyVisual!: GrimmyVisual;

  private readonly input: InputController;
  private readonly loop: FixedStepGameLoop;

  // Active Run State
  private mode: GameMode = 'adventure';
  private world: WorldId = 'manor';
  private stage = 1;
  private levelName = '古堡前厅';
  private targetDistance = 480;
  private physics: ParkourPhysics | null = null;
  private generator: TrackGenerator | null = null;
  private grimmyChaser: GrimmyChaser | null = null;

  private runSkullies = 0;
  private totalCoinsSpawnedInRun = 0;
  private runCoinsHit = 0;
  private goldCoinsHit = 0;
  private silverCoinsHit = 0;
  private runStumbles = 0;
  private runTricksCount = 0;
  private bountyKind: 'tricks' | 'coins' | 'clean' = 'tricks';
  private bountyTarget = 3;
  private bountyReward = 60;
  private bountyDone = false;
  private nextMilestoneDist = 250;
  private endlessTierReached = 1;
  private previousBestEndlessAtStart = 0;
  private endlessNewBestCelebrated = false;
  private endlessMilestoneText = '';
  private endlessMilestoneTimer = 0;
  private reviveUsedInRun = false;
  private lastKillerTrap: TrapKind | undefined = undefined;
  private cameraShakeEnabled = true;
  private startCountdownEnabled = true;
  private countdownTimer = 0;
  private readonly countdownDuration = 0.84;
  private countdownLastBeat = 0;
  private readonly tmpDangerCue: HudDangerCue = { label: '', laneX: 0, dist: 0, urgency: 0 };
  private hasDangerCue = false;
  private activeContextualHint = '';
  private runElapsed = 0;
  private trapAnimClock = 0;
  private showcaseElapsed = 0;
  private victoryElapsed = 0;
  private hitstopTimer = 0;
  private resumeRampTimer = 0;
  private slowMoRealTimer = 0;
  private shakeTimer = 0;
  private shakeDuration = 0.01;
  private shakeMag = 0;
  private lastHudPush = 0;
  private pendingSummary: RunSummary | null = null;
  private summaryShown = false;
  private showcaseDragging = false;
  private showcaseLastPointerX = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly hooks: GameUIHooks
  ) {
    this.save = loadSaveData();
    const prefs = this.save.preferences ?? DEFAULT_USER_PREFERENCES;
    this.cameraShakeEnabled = prefs.cameraShake;
    this.startCountdownEnabled = prefs.startCountdown;
    this.sound.setMuted(this.save.muted);
    this.sound.setBgmVolume(prefs.bgmVolume);
    this.sound.setSfxVolume(prefs.sfxVolume);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    // Lightweight procedural studio IBL so metallic PBR GLBs (sawblade, mace, skully, armor, torches) gleam cleanly!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    roomEnv.dispose();
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 520);

    this.hemiLight = new THREE.HemisphereLight(0x8875b8, 0x341c2c, 1.15);
    this.dirLight = new THREE.DirectionalLight(0xffdfbf, 1.5);
    this.dirLight.position.copy(this.dirLightOffset);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(2048, 2048);
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 92;
    this.dirLight.shadow.bias = -0.00045;
    this.dirLight.shadow.normalBias = 0.032;
    const d = 28;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.camera.updateProjectionMatrix();

    // Orthonormal light-view basis for flicker-free texel-snapped directional shadows
    this.dirLightFwd.copy(this.dirLightOffset).negate().normalize();
    this.dirLightRight.crossVectors(this.dirLightFwd, this.tmpWorldUp).normalize();
    this.dirLightUp.crossVectors(this.dirLightRight, this.dirLightFwd).normalize();

    this.fillLight = new THREE.PointLight(0xff7b29, 2.2, 28);
    this.scene.add(this.hemiLight, this.dirLight, this.dirLight.target, this.fillLight);

    this.textures = createProceduralTextures();
    this.trackRenderer = new TrackRenderer(this.models, this.textures);
    this.scene.add(this.trackRenderer.worldGroup);
    this.scene.add(this.deathSystem.group);
    this.scene.add(this.parkourFx.group);
    this.scene.add(this.reaperWave.group);
    this.scene.add(this.ambientWorldFx.points);
    this.scene.add(this.showcaseGroup);
    this.scene.add(this.nightSkyGroup);
    this.showcaseRimLight.position.set(-0.4, 3.2, -2.8);
    this.showcaseWarmRimLight.position.set(2.3, 1.9, -2.8);
    this.showcaseGroup.add(this.showcaseRimLight, this.showcaseWarmRimLight);
    this.applyGraphicsQuality(this.save.graphicsQuality ?? 'high', false);

    this.input = new InputController({
      onPauseToggle: () => this.togglePause(),
      onQuickRestart: () => {
        if (this.screen === 'DEAD' || this.screen === 'VICTORY' || this.screen === 'PAUSED' || this.practice || this.failurePractice) {
          this.restartRun();
        }
      },
      onMildToggle: () => this.toggleMildMode(),
      onMuteToggle: () => this.toggleMute(),
      onUseItem1: () => this.usePocketConsumable('chrono_charm'),
      onUseItem2: () => this.usePocketConsumable('rocket_start'),
    });

    this.loop = new FixedStepGameLoop({
      onFrame: () => {
        if (this.screen === 'PLAYING' || this.screen === 'PAUSED') {
          // Keep sampling Start edges behind dialogs while suppressing their pause action.
          this.input.pollControlButtons(undefined, !this.hooks.isModalInteraction?.());
        }
      },
      onFixedUpdate: (dt) => this.fixedUpdate(dt),
      onRender: (_alpha, realDt) => this.renderFrame(realDt),
    });

    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.canvas.addEventListener('pointerdown', this.handleShowcasePointerDown);
    window.addEventListener('pointermove', this.handleShowcasePointerMove);
    window.addEventListener('pointerup', this.handleShowcasePointerUp);
    window.addEventListener('pointercancel', this.handleShowcasePointerUp);
    this.canvas.addEventListener('dblclick', this.handleShowcaseDblClick);
  }

  async init(): Promise<void> {
    await this.models.preloadMenu();

    this.fredAvatar = new FredAvatar(this.models);
    this.fredAvatar.setSkin(this.save.equippedSkin);
    this.scene.add(this.fredAvatar.root);

    this.grimmyVisual = new GrimmyVisual(this.models);
    this.scene.add(this.grimmyVisual.root);

    this.buildShowcaseBackdrop();
    this.buildNightSkyBackdrop();
    this.applyWorldTheme('manor');
    this.enterMenuScreen('MENU');

    this.input.attach(window);
    this.initialized = true;
    if (!document.hidden) this.loop.start();
    this.exposeDebugHandle();
  }

  public prepareTrack(): Promise<void> {
    return this.trackLoading ??= this.models.preloadTrack().then(() => {
      this.trackReady = true;
    });
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.ownedGeos.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.ownedMats.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.ownedTexs.push(tex);
    return tex;
  }

  private makeShowcaseCanvasTex(
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    repeatX = 1,
    repeatY = 1,
    isLinear = false
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    draw(ctx, w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isLinear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return this.trackTex(tex);
  }

  private createGothicLancetGeo(width: number, height: number): THREE.ShapeGeometry {
    const hw = width * 0.5;
    const springY = height * 0.64;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, springY);
    shape.quadraticCurveTo(hw * 0.85, height * 0.86, 0, height);
    shape.quadraticCurveTo(-hw * 0.85, height * 0.86, -hw, springY);
    shape.closePath();

    const geo = new THREE.ShapeGeometry(shape, 12);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (uv.getX(i) + hw) / width, uv.getY(i) / height);
    }
    uv.needsUpdate = true;
    return this.trackGeo(geo);
  }

  private createShowcaseTextures(): {
    flagstoneMap: THREE.CanvasTexture;
    flagstoneBump: THREE.CanvasTexture;
    runeApronMap: THREE.CanvasTexture;
    stainedGlassMap: THREE.CanvasTexture;
    bannerMap: THREE.CanvasTexture;
  } {
    const flagstoneMap = this.makeShowcaseCanvasTex(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = '#333937';
        ctx.fillRect(0, 0, w, h);
        const rows = 8;
        const cols = 6;
        const rh = h / rows;
        const cw = w / cols;
        for (let r = 0; r < rows; r++) {
          const off = (r % 2) * (cw * 0.5);
          for (let c = -1; c <= cols; c++) {
            const x = c * cw + off + 3;
            const y = r * rh + 3;
            const bw = cw - 6;
            const bh = rh - 6;
            const v = 40 + ((r * 19 + c * 31) & 19);
            ctx.fillStyle = `rgb(${v + 24}, ${v + 25}, ${v + 20})`;
            ctx.fillRect(x, y, bw, bh);
            ctx.fillStyle = 'rgba(205, 208, 190, 0.08)';
            ctx.fillRect(x, y, bw, 2);
            ctx.fillRect(x, y, 2, bh);
            ctx.fillStyle = 'rgba(8, 5, 16, 0.42)';
            ctx.fillRect(x, y + bh - 2, bw, 2);
            ctx.fillRect(x + bw - 2, y, 2, bh);
          }
        }
      },
      10,
      10
    );

    const flagstoneBump = this.makeShowcaseCanvasTex(
      256,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#202020';
        ctx.fillRect(0, 0, w, h);
        const rows = 8;
        const cols = 6;
        const rh = h / rows;
        const cw = w / cols;
        for (let r = 0; r < rows; r++) {
          const off = (r % 2) * (cw * 0.5);
          for (let c = -1; c <= cols; c++) {
            const x = c * cw + off + 2;
            const y = r * rh + 2;
            const bw = cw - 4;
            const bh = rh - 4;
            const v = 165 + ((r * 19 + c * 31) & 45);
            ctx.fillStyle = `rgb(${v},${v},${v})`;
            ctx.fillRect(x, y, bw, bh);
          }
        }
      },
      10,
      10,
      true
    );

    const runeApronMap = this.makeShowcaseCanvasTex(512, 512, (ctx, w, h) => {
      const c = w * 0.5;
      const rad = ctx.createRadialGradient(c, c, 20, c, c, c);
      rad.addColorStop(0.0, '#545956');
      rad.addColorStop(0.62, '#424945');
      rad.addColorStop(0.84, '#343a38');
      rad.addColorStop(1.0, '#272d2b');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, w, h);

      // Radial stone masonry spokes converging at center
      ctx.strokeStyle = 'rgba(18, 12, 32, 0.72)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(a) * 58, c + Math.sin(a) * 58);
        ctx.lineTo(c + Math.cos(a) * 246, c + Math.sin(a) * 246);
        ctx.stroke();
      }
      for (const rr of [92, 148, 198]) {
        ctx.beginPath();
        ctx.arc(c, c, rr, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Octagonal antique gold filigree border + glowing arcane rune ring
      ctx.strokeStyle = 'rgba(244, 192, 74, 0.84)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(c, c, 224, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(c, c, 186, 0, Math.PI * 2);
      ctx.stroke();

      // Subtle glowing turquoise-gold gothic rune glyphs in apron band
      ctx.save();
      ctx.translate(c, c);
      for (let i = 0; i < 24; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI * 2) / 24);
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(122, 224, 255, 0.78)' : 'rgba(255, 208, 92, 0.78)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(0, -214);
        ctx.lineTo(0, -196);
        if (i % 3 === 0) {
          ctx.moveTo(-6, -209);
          ctx.lineTo(6, -203);
          ctx.moveTo(-5, -199);
          ctx.lineTo(5, -209);
        } else if (i % 3 === 1) {
          ctx.moveTo(-6, -206);
          ctx.lineTo(0, -214);
          ctx.lineTo(6, -206);
        } else {
          ctx.moveTo(-5, -205);
          ctx.lineTo(5, -205);
          ctx.moveTo(0, -213);
          ctx.lineTo(6, -200);
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Inner medallion ring
      ctx.strokeStyle = 'rgba(242, 188, 68, 0.65)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c, c, 64, 0, Math.PI * 2);
      ctx.stroke();
    });

    const stainedGlassMap = this.makeShowcaseCanvasTex(256, 512, (ctx, w, h) => {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0.0, '#1e1c4a');
      bg.addColorStop(0.32, '#5e246e');
      bg.addColorStop(0.65, '#3b2468');
      bg.addColorStop(1.0, '#181436');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Jewel-toned diamond glass quarries
      const colors = ['#782454', '#304ca8', '#8d2a44', '#4d3090', '#b86c22'];
      const cols = 6;
      const rows = 12;
      const cw = w / cols;
      const rh = h / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cw;
          const y = r * rh;
          ctx.fillStyle = colors[(r * 3 + c * 5) % colors.length];
          ctx.globalAlpha = 0.72;
          ctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
        }
      }
      ctx.globalAlpha = 1.0;

      // Glowing rose oculus medallion near upper third
      const rx = w * 0.5;
      const ry = h * 0.28;
      const glow = ctx.createRadialGradient(rx, ry, 8, rx, ry, 76);
      glow.addColorStop(0.0, 'rgba(255, 224, 128, 0.92)');
      glow.addColorStop(0.45, 'rgba(138, 178, 255, 0.58)');
      glow.addColorStop(0.85, 'rgba(196, 68, 138, 0.34)');
      glow.addColorStop(1.0, 'rgba(24, 18, 48, 0.0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(rx, ry, 76, 0, Math.PI * 2);
      ctx.fill();

      // Leadwork tracery & mullions
      ctx.strokeStyle = '#120d1e';
      ctx.lineWidth = 6;
      for (let c = 1; c < cols; c++) {
        ctx.beginPath();
        ctx.moveTo(c * cw, 0);
        ctx.lineTo(c * cw, h);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * rh);
        ctx.lineTo(w, r * rh);
        ctx.stroke();
      }
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(rx, ry, 54, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rx, ry, 26, 0, Math.PI * 2);
      ctx.stroke();
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + Math.cos(a) * 54, ry + Math.sin(a) * 54);
        ctx.stroke();
      }
    });

    const bannerMap = this.makeShowcaseCanvasTex(128, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      // Swallowtail banner silhouette
      ctx.beginPath();
      ctx.moveTo(4, 0);
      ctx.lineTo(w - 4, 0);
      ctx.lineTo(w - 4, h - 42);
      ctx.lineTo(w * 0.5, h - 8);
      ctx.lineTo(4, h - 42);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#a81c32');
      grad.addColorStop(0.55, '#7e1226');
      grad.addColorStop(1.0, '#4f0a17');
      ctx.fillStyle = grad;
      ctx.fill();

      // Gold embroidered border
      ctx.strokeStyle = '#e8b642';
      ctx.lineWidth = 6;
      ctx.stroke();

      // Central golden Gothic crest diamond + skull silhouette motif
      ctx.strokeStyle = 'rgba(244, 200, 82, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, 48);
      ctx.lineTo(w * 0.78, 108);
      ctx.lineTo(w * 0.5, 168);
      ctx.lineTo(w * 0.22, 108);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#f2c95a';
      ctx.beginPath();
      ctx.arc(w * 0.5, 102, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(w * 0.5 - 9, 114, 18, 10);
      ctx.fillStyle = '#5c0b1b';
      ctx.beginPath();
      ctx.arc(w * 0.5 - 6, 101, 3.5, 0, Math.PI * 2);
      ctx.arc(w * 0.5 + 6, 101, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });

    return { flagstoneMap, flagstoneBump, runeApronMap, stainedGlassMap, bannerMap };
  }

  private createBrazierFlameTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    // Painterly multi-tongue fire silhouette (warm amber outer plume + white-gold core)
    const drawTongue = (cx: number, cy: number, rx: number, ry: number, c0: string, c1: string) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
      grad.addColorStop(0, c0);
      grad.addColorStop(0.5, c1);
      grad.addColorStop(1, 'rgba(255, 90, 10, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    drawTongue(64, 78, 40, 48, 'rgba(255, 130, 24, 0.92)', 'rgba(255, 62, 10, 0.46)');
    drawTongue(50, 56, 22, 38, 'rgba(255, 168, 42, 0.72)', 'rgba(255, 76, 12, 0.0)');
    drawTongue(78, 58, 20, 36, 'rgba(255, 152, 34, 0.68)', 'rgba(255, 72, 12, 0.0)');
    drawTongue(64, 42, 18, 34, 'rgba(255, 210, 82, 0.85)', 'rgba(255, 120, 20, 0.0)');
    drawTongue(64, 86, 20, 28, 'rgba(255, 252, 210, 0.98)', 'rgba(255, 214, 96, 0.55)');

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createIronBrazier(
    x: number,
    z: number,
    phase: number,
    stoneMat: THREE.MeshStandardMaterial,
    trimMat: THREE.MeshStandardMaterial,
    ironMat: THREE.MeshStandardMaterial,
    coalMat: THREE.MeshStandardMaterial,
    flameOuterMat: THREE.MeshBasicMaterial,
    flameInnerMat: THREE.MeshBasicMaterial
  ): void {
    const floorY = -0.6;
    const ped = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.30, 0.38, 0.84, 8)), stoneMat);
    ped.position.set(x, floorY + 0.42, z);
    ped.rotation.y = Math.PI / 8;
    ped.castShadow = true;
    ped.receiveShadow = true;

    const cap = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.39, 0.33, 0.11, 8)), trimMat);
    cap.position.set(x, floorY + 0.895, z);
    cap.rotation.y = Math.PI / 8;
    cap.castShadow = true;

    const stem = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.18, 0.24, 8)), ironMat);
    stem.position.set(x, floorY + 1.07, z);

    const bowl = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.42, 0.19, 0.28, 8)), ironMat);
    bowl.position.set(x, floorY + 1.29, z);
    bowl.rotation.y = Math.PI / 8;
    bowl.castShadow = true;

    const bowlRim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.42, 0.042, 6, 8)), ironMat);
    bowlRim.rotation.x = -Math.PI * 0.5;
    bowlRim.rotation.z = Math.PI / 8;
    bowlRim.position.set(x, floorY + 1.43, z);

    const coals = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.28, 10, 8)), coalMat);
    coals.scale.set(1.1, 0.42, 1.1);
    coals.position.set(x, floorY + 1.41, z);

    // Crossed painterly fire billboard planes (bottom-pivoted for natural flicker)
    const outerGeo = this.trackGeo(new THREE.PlaneGeometry(0.76, 0.96));
    outerGeo.translate(0, 0.44, 0);
    const innerGeo = this.trackGeo(new THREE.PlaneGeometry(0.54, 0.72));
    innerGeo.translate(0, 0.34, 0);

    const flameOuter = new THREE.Mesh(outerGeo, flameOuterMat);
    flameOuter.position.set(x, floorY + 1.38, z);
    const flameOuterCross = new THREE.Mesh(outerGeo, flameOuterMat);
    flameOuterCross.rotation.y = Math.PI * 0.5;
    flameOuter.add(flameOuterCross);

    const flameInner = new THREE.Mesh(innerGeo, flameInnerMat);
    flameInner.position.set(x, floorY + 1.38, z);
    flameInner.rotation.y = Math.PI * 0.25;
    const flameInnerCross = new THREE.Mesh(innerGeo, flameInnerMat);
    flameInnerCross.rotation.y = Math.PI * 0.5;
    flameInner.add(flameInnerCross);

    this.showcaseBraziers.push({ outer: flameOuter, inner: flameInner, phase });
    this.showcaseGroup.add(ped, cap, stem, bowl, bowlRim, coals, flameOuter, flameInner);
  }

  private buildShowcaseBackdrop(): void {
    const tex = this.createShowcaseTextures();
    const floorY = -0.6;

    const stoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.textures.manorWall,
        bumpMap: this.textures.manorWallBump,
        bumpScale: 0.065,
        color: 0xc4c2b7,
        roughness: 0.88,
      })
    );
    const darkTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x555b5c,
        map: this.textures.manorWall,
        bumpMap: this.textures.manorWallBump,
        bumpScale: 0.04,
        roughness: 0.9,
        metalness: 0,
      })
    );
    const goldTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb39758,
        metalness: 0.82,
        roughness: 0.43,
      })
    );
    const ironMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x343b3d,
        map: this.textures.ironMetal,
        bumpMap: this.textures.ironMetalBump,
        bumpScale: 0.015,
        metalness: 0.82,
        roughness: 0.52,
      })
    );

    // 1. Expansive moonlit Gothic courtyard flagstones
    const floor = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(76, 76)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: tex.flagstoneMap,
          bumpMap: tex.flagstoneBump,
          bumpScale: 0.06,
          roughness: 0.86,
        })
      )
    );
    floor.rotation.x = -Math.PI * 0.5;
    floor.position.set(0, floorY, -12);
    floor.receiveShadow = true;
    this.showcaseGroup.add(floor);

    // 2. Stepped Octagonal Stone Plinth with Rune-Trimmed Apron (top strictly at y = 0 for Fred & Grimmy)
    const daisTop = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.38, 2.54, 0.20, 8)), stoneMat);
    daisTop.position.set(0, -0.10, 0);
    daisTop.rotation.y = Math.PI / 8;
    daisTop.receiveShadow = true;

    const runeApron = new THREE.Mesh(
      this.trackGeo(new THREE.CircleGeometry(2.34, 8)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: tex.runeApronMap,
          emissiveMap: tex.runeApronMap,
          emissive: 0x6cb8ff,
          emissiveIntensity: 0.09,
          roughness: 0.8,
        })
      )
    );
    runeApron.rotation.x = -Math.PI * 0.5;
    runeApron.rotation.z = Math.PI / 8;
    runeApron.position.set(0, 0.005, 0);
    runeApron.receiveShadow = true;

    const goldCollar = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(2.39, 0.052, 10, 8)), goldTrimMat);
    goldCollar.rotation.x = -Math.PI * 0.5;
    goldCollar.rotation.z = Math.PI / 8;
    goldCollar.position.set(0, 0.0, 0);

    const daisMid = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(3.08, 3.28, 0.20, 8)), stoneMat);
    daisMid.position.set(0, -0.30, 0);
    daisMid.rotation.y = Math.PI / 8;
    daisMid.receiveShadow = true;

    const midFillet = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(3.08, 0.032, 8, 8)), darkTrimMat);
    midFillet.rotation.x = -Math.PI * 0.5;
    midFillet.rotation.z = Math.PI / 8;
    midFillet.position.set(0, -0.205, 0);

    const daisBase = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(3.86, 4.10, 0.20, 8)), stoneMat);
    daisBase.position.set(0, -0.50, 0);
    daisBase.rotation.y = Math.PI / 8;
    daisBase.receiveShadow = true;

    this.showcaseGroup.add(daisTop, runeApron, goldCollar, daisMid, midFillet, daisBase);

    // 3. Carved Stone Balustrade / Railings along rear sanctuary arc (strictly z <= -1.78, waist-low)
    const balR = 4.38;
    const anglesDeg = [24, 56, 90, 124, 156];
    const posts = anglesDeg.map((deg) => {
      const rad = (deg * Math.PI) / 180;
      return { x: Math.cos(rad) * balR, z: -Math.sin(rad) * balR };
    });
    const newelGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.88, 0.36));
    const capGeo = this.trackGeo(new THREE.BoxGeometry(0.44, 0.10, 0.44));
    const finialGeo = this.trackGeo(new THREE.ConeGeometry(0.14, 0.20, 4));
    const balusterGeo = this.trackGeo(new THREE.CylinderGeometry(0.055, 0.075, 0.44, 8));
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      const newel = new THREE.Mesh(newelGeo, stoneMat);
      newel.position.set(p.x, floorY + 0.44, p.z);
      newel.castShadow = true;
      newel.receiveShadow = true;
      const cap = new THREE.Mesh(capGeo, darkTrimMat);
      cap.position.set(p.x, floorY + 0.93, p.z);
      const fin = new THREE.Mesh(finialGeo, stoneMat);
      fin.position.set(p.x, floorY + 1.08, p.z);
      fin.rotation.y = Math.PI * 0.25;
      this.showcaseGroup.add(newel, cap, fin);

      if (i < posts.length - 1) {
        const n = posts[i + 1];
        const mx = (p.x + n.x) * 0.5;
        const mz = (p.z + n.z) * 0.5;
        const dx = n.x - p.x;
        const dz = n.z - p.z;
        const span = Math.hypot(dx, dz);
        const yaw = Math.atan2(-dz, dx);

        const railBot = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(span, 0.16, 0.24)), darkTrimMat);
        railBot.position.set(mx, floorY + 0.08, mz);
        railBot.rotation.y = yaw;
        railBot.receiveShadow = true;

        const railTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(span, 0.11, 0.26)), darkTrimMat);
        railTop.position.set(mx, floorY + 0.65, mz);
        railTop.rotation.y = yaw;
        railTop.castShadow = true;
        this.showcaseGroup.add(railBot, railTop);

        for (let b = 1; b <= 4; b++) {
          const t = b / 5;
          const bal = new THREE.Mesh(balusterGeo, stoneMat);
          bal.position.set(p.x + dx * t, floorY + 0.38, p.z + dz * t);
          bal.castShadow = true;
          this.showcaseGroup.add(bal);
        }
      }
    }

    // 4. Framing Gothic Cloister Pillars, Pointed Arches & Recessed Stained-Glass Alcoves
    //    Central arch spans x = -1.75..+1.75 (open to moon, distant gatehouse & skyline!)
    //    Left & Right stained-glass alcoves span [-3.05..-1.75] & [+1.75..+3.05] behind Grimmy & Fred.
    const pierShaftGeo = this.trackGeo(new THREE.BoxGeometry(0.48, 3.16, 0.54));
    const pierBaseGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 0.40, 0.72));
    const pierCapGeo = this.trackGeo(new THREE.BoxGeometry(0.66, 0.22, 0.70));
    const addPier = (x: number, z: number, rotY = 0) => {
      const shaft = new THREE.Mesh(pierShaftGeo, stoneMat);
      shaft.position.set(x, floorY + 1.78, z);
      shaft.rotation.y = rotY;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      const base = new THREE.Mesh(pierBaseGeo, darkTrimMat);
      base.position.set(x, floorY + 0.20, z);
      base.rotation.y = rotY;
      base.receiveShadow = true;
      const cap = new THREE.Mesh(pierCapGeo, darkTrimMat);
      cap.position.set(x, floorY + 3.46, z);
      cap.rotation.y = rotY;
      this.showcaseGroup.add(shaft, base, cap);
    };

    const addPointedArchRib = (x1: number, z1: number, x2: number, z2: number, springY: number, apexY: number) => {
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const dx = x2 - x1;
      const dz = z2 - z1;
      const span = Math.hypot(dx, dz);
      const halfSpan = span * 0.5;
      const archH = apexY - springY;
      const yaw = Math.atan2(-dz, dx);
      const dirX = dx / span;
      const dirZ = dz / span;

      // True equilateral Gothic ogive curve (5 curved stone voussoirs per side!)
      const segs = 5;
      const sin60 = Math.sin(Math.PI / 3);
      for (const side of [-1, 1]) {
        for (let i = 0; i < segs; i++) {
          const t0 = i / segs;
          const t1 = (i + 1) / segs;
          const s0 = 2 * Math.cos((t0 * Math.PI) / 3) - 1;
          const s1 = 2 * Math.cos((t1 * Math.PI) / 3) - 1;
          const y0 = springY + (archH * Math.sin((t0 * Math.PI) / 3)) / sin60;
          const y1 = springY + (archH * Math.sin((t1 * Math.PI) / 3)) / sin60;

          const p0Dist = side * s0 * halfSpan;
          const p1Dist = side * s1 * halfSpan;
          const segDx = p1Dist - p0Dist;
          const segDy = y1 - y0;
          const segLen = Math.hypot(segDx, segDy) + 0.08;
          const segMidDist = (p0Dist + p1Dist) * 0.5;
          const segMidY = (y0 + y1) * 0.5;
          const segPitch = Math.atan2(segDy, segDx);

          const voussoir = new THREE.Mesh(
            this.trackGeo(new THREE.BoxGeometry(segLen, 0.30, 0.46)),
            i % 2 === 0 ? stoneMat : darkTrimMat
          );
          voussoir.position.set(mx + dirX * segMidDist, segMidY, mz + dirZ * segMidDist);
          voussoir.rotation.order = 'YXZ';
          voussoir.rotation.y = yaw;
          voussoir.rotation.z = segPitch;
          voussoir.castShadow = true;
          this.showcaseGroup.add(voussoir);
        }
      }
      const keystone = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 0.46, 0.52)), darkTrimMat);
      keystone.position.set(mx, apexY + 0.02, mz);
      keystone.rotation.y = yaw;
      const spirelet = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.18, 0.42, 4)), goldTrimMat);
      spirelet.position.set(mx, apexY + 0.44, mz);
      spirelet.rotation.y = yaw + Math.PI * 0.25;
      this.showcaseGroup.add(keystone, spirelet);
    };

    const innerZ = -5.55;
    const outerX = 4.92;
    const outerZ = -4.25;
    addPier(-1.78, innerZ);
    addPier(1.78, innerZ);
    addPier(-3.12, innerZ);
    addPier(3.12, innerZ);
    addPier(-outerX, outerZ, 0.48);
    addPier(outerX, outerZ, -0.48);

    // Central open sanctuary pointed arch (curved ogive apex at y = 4.22 framing the moon!)
    addPointedArchRib(-1.78, innerZ, 1.78, innerZ, floorY + 3.46, 4.22);
    // Flanking outer wing pointed arches
    addPointedArchRib(-outerX, outerZ, -3.12, innerZ, floorY + 3.46, 3.84);
    addPointedArchRib(3.12, innerZ, outerX, outerZ, floorY + 3.46, 3.84);

    // Recessed glowing stained-glass lancet alcoves (behind Grimmy in Menu, behind Fred in Menu & Shop)
    const glassGeo = this.createGothicLancetGeo(0.86, 2.38);
    const glassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tex.stainedGlassMap,
        emissiveMap: tex.stainedGlassMap,
        emissive: 0xffffff,
        emissiveIntensity: 0.96,
        roughness: 0.26,
      })
    );
    const alcoveSillGeo = this.trackGeo(new THREE.BoxGeometry(1.06, 0.96, 0.50));
    const alcoveBackGeo = this.trackGeo(new THREE.BoxGeometry(1.12, 3.55, 0.22));
    const alcoveCapGeo = this.trackGeo(new THREE.ConeGeometry(0.68, 1.08, 4));
    for (const sx of [-1, 1]) {
      const ax = sx * 2.42;
      const sill = new THREE.Mesh(alcoveSillGeo, darkTrimMat);
      sill.position.set(ax, floorY + 0.48, innerZ - 0.05);
      sill.receiveShadow = true;

      const backWall = new THREE.Mesh(alcoveBackGeo, stoneMat);
      backWall.position.set(ax, floorY + 1.78, innerZ - 0.22);
      backWall.receiveShadow = true;

      const hood = new THREE.Mesh(alcoveCapGeo, darkTrimMat);
      hood.position.set(ax, floorY + 4.02, innerZ - 0.16);
      hood.rotation.y = Math.PI * 0.25;

      const lancet = new THREE.Mesh(glassGeo, glassMat);
      lancet.position.set(ax, floorY + 0.96, innerZ - 0.09);

      this.showcaseGroup.add(sill, backWall, hood, lancet);
    }

    // 5. Swaying Crimson Tapestry Banners (hanging cleanly on outer pier shafts, clear of stained glass)
    const bannerGeo = this.trackGeo(new THREE.PlaneGeometry(0.56, 1.66, 1, 6));
    bannerGeo.translate(0, -0.83, 0);
    const bannerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tex.bannerMap,
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        roughness: 0.78,
      })
    );
    const rodGeo = this.trackGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 8));
    const rodEndGeo = this.trackGeo(new THREE.SphereGeometry(0.048, 8, 6));
    for (const [bx, by, bz, rotY, phase] of [
      [-3.24, 2.74, -5.22, 0.14, 0.0],
      [3.24, 2.74, -5.22, -0.14, 1.7],
      [-4.76, 2.70, -4.08, 0.48, 2.8],
      [4.76, 2.70, -4.08, -0.48, 4.1],
    ]) {
      const rod = new THREE.Mesh(rodGeo, ironMat);
      rod.rotation.z = Math.PI * 0.5;
      rod.rotation.y = rotY;
      rod.position.set(bx, by, bz);

      const endL = new THREE.Mesh(rodEndGeo, goldTrimMat);
      endL.position.set(bx - Math.cos(rotY) * 0.36, by, bz + Math.sin(rotY) * 0.36);
      const endR = new THREE.Mesh(rodEndGeo, goldTrimMat);
      endR.position.set(bx + Math.cos(rotY) * 0.36, by, bz - Math.sin(rotY) * 0.36);

      const banner = new THREE.Mesh(bannerGeo, bannerMat);
      banner.position.set(bx, by, bz);
      banner.rotation.y = rotY;
      banner.castShadow = true;
      this.showcaseBanners.push({ mesh: banner, phase });
      this.showcaseGroup.add(rod, endL, endR, banner);
    }

    // 6. Wall Torch Sconces (GLB) + 4 Flickering Wrought-Iron Courtyard Braziers
    for (const sx of [-1, 1]) {
      const { scene: torch } = this.models.instantiate('torch', false);
      torch.position.set(sx * 1.78, 1.92, innerZ + 0.34);
      torch.rotation.x = 0.16;
      torch.scale.setScalar(1.16);
      this.showcaseTorches.push(torch);
      this.showcaseGroup.add(torch);
    }

    const flameTex = this.createBrazierFlameTexture();
    const coalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff5a12,
        emissive: 0xff3b00,
        emissiveIntensity: 2.0,
        roughness: 0.45,
      })
    );
    const flameOuterMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff8a24,
        map: flameTex,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const flameInnerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe88c,
        map: flameTex,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    for (const [bx, bz, phase] of [
      [-2.42, -3.45, 0.2],
      [2.42, -3.45, 1.9],
      [-4.45, -3.72, 3.4],
      [4.45, -3.72, 4.9],
    ]) {
      this.createIronBrazier(bx, bz, phase, stoneMat, darkTrimMat, ironMat, coalMat, flameOuterMat, flameInnerMat);
    }

    // 7. Distant Gothic Gatehouse Arch & Multi-Depth Spire Watchtowers visible through central arch
    const { scene: menuArch } = this.models.instantiate('gothic_arch', false);
    menuArch.position.set(0, floorY, -17.5);
    menuArch.scale.setScalar(0.45);
    this.showcaseGroup.add(menuArch);

    for (const [tx, ty, tz, sc] of [
      [-8.8, 0.8, -23.5, 0.50],
      [9.4, 1.1, -24.5, 0.54],
      [-16.5, 2.0, -32.0, 0.60],
      [17.5, 2.2, -33.0, 0.62],
    ]) {
      const { scene: spire } = this.models.instantiate('spire_tower', false);
      spire.position.set(tx, ty, tz);
      spire.scale.setScalar(sc);
      this.showcaseGroup.add(spire);
    }
  }

  private createSkyGradientTexture(world: WorldId, sceneryId: SceneryId = 'original'): THREE.CanvasTexture {
    const scenery = getSceneryForWorld(world, sceneryId);
    const cacheKey = `${world}:${scenery?.id ?? 'original'}`;
    const cached = this.skyTexCache[cacheKey];
    if (cached) return cached;
    const theme = getSceneryTheme(world, sceneryId);
    const w = 1024;
    const h = 512;
    const canvas = document.createElement('canvas');
    const scale = world === 'manor' && !scenery ? 2 : 1;
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);

    // 1. Rich panoramic base sky gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (scenery) {
      grad.addColorStop(0.0, theme.skyTopHex);
      grad.addColorStop(0.23, theme.skyTopHex);
      grad.addColorStop(0.40, theme.skyMidHex);
      grad.addColorStop(0.51, theme.skyHorizonHex);
      grad.addColorStop(0.70, theme.skyMidHex);
      grad.addColorStop(1.0, theme.skyTopHex);
    } else if (world === 'caves') {
      grad.addColorStop(0.0, '#070205');
      grad.addColorStop(0.28, '#1d080f');
      grad.addColorStop(0.44, '#561614');
      grad.addColorStop(0.52, '#c84214');
      grad.addColorStop(0.56, '#ff6d22');
      grad.addColorStop(0.66, '#481009');
      grad.addColorStop(1.0, '#120406');
    } else if (world === 'stakes') {
      grad.addColorStop(0.0, theme.skyTopHex);
      grad.addColorStop(0.30, theme.skyMidHex);
      grad.addColorStop(0.47, theme.skyHorizonHex);
      grad.addColorStop(0.54, '#3c6eb5');
      grad.addColorStop(0.65, '#193566');
      grad.addColorStop(1.0, '#08142e');
    } else if (world === 'trials') {
      grad.addColorStop(0.0, theme.skyTopHex);
      grad.addColorStop(0.30, theme.skyMidHex);
      grad.addColorStop(0.48, theme.skyHorizonHex);
      grad.addColorStop(0.55, '#195f5e');
      grad.addColorStop(0.65, '#0b2d30');
      grad.addColorStop(1.0, '#040e12');
    } else {
      grad.addColorStop(0.0, theme.skyTopHex);
      grad.addColorStop(0.30, theme.skyMidHex);
      grad.addColorStop(0.48, theme.skyHorizonHex);
      grad.addColorStop(0.55, '#465563');
      grad.addColorStop(0.64, '#26323e');
      grad.addColorStop(1.0, '#101822');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 2. World-specific horizon & dome atmosphere (calibrated ~2.84 px/deg on equirectangular dome)
    const horizonY = 262;
    const TAU = Math.PI * 2;
    const samplePeriodic = (u: number, f1: number, f2: number, f3: number, p1: number, p2: number) =>
      Math.sin(u * TAU * f1 + p1) * 0.52 +
      Math.sin(u * TAU * f2 + p2) * 0.30 +
      Math.cos(u * TAU * f3 - p1) * 0.18;

    if (scenery) {
      // Periodic horizon profiles join cleanly at both ends of the sky dome.
      for (let layer = 0; layer < 3; layer++) {
        const ridgeColor = new THREE.Color(theme.fogHex).lerp(new THREE.Color(theme.bgHex), layer * 0.30);
        ctx.fillStyle = `#${ridgeColor.getHexString()}`;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 4) {
          const ridge = Math.abs(samplePeriodic(x / w, 4, 9, 17, 0.4 + layer, 1.7));
          const height = sceneryId === 'aurora-peaks' ? 42 : sceneryId === 'sand-ruins' ? 10 : 18;
          ctx.lineTo(x, horizonY + layer * 9 - ridge * height);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      }
      if (sceneryId === 'aurora-peaks' || sceneryId === 'astral-temple') {
        for (let band = 0; band < 3; band++) {
          const aurora = ctx.createLinearGradient(0, 80, 0, horizonY - 20);
          aurora.addColorStop(0, 'rgba(85, 235, 204, 0)');
          aurora.addColorStop(0.70, band === 1 ? 'rgba(168, 117, 240, 0.24)' : 'rgba(85, 235, 204, 0.30)');
          aurora.addColorStop(1, 'rgba(85, 235, 204, 0)');
          ctx.fillStyle = aurora;
          ctx.beginPath();
          for (let x = 0; x <= w; x += 8) {
            const y = 125 + band * 18 + Math.sin(x / w * TAU * 2 + band) * 24;
            if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          for (let x = w; x >= 0; x -= 8) {
            ctx.lineTo(x, 190 + band * 12 + Math.sin(x / w * TAU * 2 + band) * 24);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (world === 'manor') {
      // Soft twilight glow band above the horizon
      const glow = ctx.createLinearGradient(0, horizonY - 34, 0, horizonY + 14);
      glow.addColorStop(0, 'rgba(111, 130, 148, 0.0)');
      glow.addColorStop(0.6, 'rgba(122, 140, 154, 0.12)');
      glow.addColorStop(1, 'rgba(48, 62, 75, 0.0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, horizonY - 34, w, 48);

      // Far moonlit mountain range (low, hugging horizon ~2..6 deg above horizon)
      ctx.fillStyle = '#635e89';
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) {
        const u = x / w;
        const ridge = samplePeriodic(u, 4, 9, 17, 0.4, 1.7);
        const y = horizonY - 6 - Math.abs(ridge) * 14;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Near jagged gothic ridge + distant citadel silhouettes
      ctx.fillStyle = '#434973';
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 6) {
        const u = x / w;
        const ridge = samplePeriodic(u, 6, 13, 23, 1.2, 2.9);
        const y = horizonY - 2 - Math.abs(ridge) * 9;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // Seamless Gothic Citadel & Spire silhouettes around the horizon
      const spireCount = 24;
      const step = w / spireCount;
      for (let i = 0; i < spireCount; i++) {
        const cx = i * step + step * 0.5;
        const tw = 9 + ((i * 7) % 9);
        const th = 9 + ((i * 11) % 13);
        const baseY = horizonY;
        ctx.fillStyle = '#343a62';
        ctx.fillRect(cx - tw * 0.5, baseY - th, tw, th + 18);
        ctx.beginPath();
        ctx.moveTo(cx - tw * 0.62, baseY - th);
        ctx.lineTo(cx, baseY - th - (7 + (i % 3) * 4));
        ctx.lineTo(cx + tw * 0.62, baseY - th);
        ctx.closePath();
        ctx.fill();
        if (i % 2 === 0) {
          ctx.fillStyle = 'rgba(255, 198, 122, 0.76)';
          for (const x of [-2, 0, 2]) ctx.fillRect(cx + x, baseY - th + 3, 0.75, 2.25);
        }
      }
    } else if (world === 'caves') {
      // Subterranean volcanic cavern dome ceiling & stalactite vault ribs visible in upper frame (+16..+32 deg -> y 168..214)
      ctx.fillStyle = '#070205';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let x = 0; x <= w; x += 6) {
        const u = x / w;
        const arch = Math.sin(u * TAU * 4 + 0.3) * 14;
        const spike = Math.max(0, samplePeriodic(u, 11, 23, 37, 0.8, 1.3)) * 28;
        const hang = 176 + arch + spike;
        ctx.lineTo(x, hang);
      }
      ctx.lineTo(w, 0);
      ctx.closePath();
      ctx.fill();

      // Subtle glowing fissure veins on cavern dome rock
      ctx.strokeStyle = 'rgba(255, 92, 24, 0.16)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const bx = (i + 0.5) * (w / 8);
        ctx.beginPath();
        ctx.moveTo(bx, 110);
        ctx.lineTo(bx + ((i & 1) === 0 ? 18 : -16), 160);
        ctx.lineTo(bx + ((i & 1) === 0 ? 6 : -8), 184);
        ctx.stroke();
      }

      // Luminous horizon magma glow bloom
      const magmaGlow = ctx.createLinearGradient(0, horizonY - 40, 0, horizonY + 28);
      magmaGlow.addColorStop(0.0, 'rgba(255, 90, 20, 0.0)');
      magmaGlow.addColorStop(0.52, 'rgba(255, 110, 28, 0.44)');
      magmaGlow.addColorStop(0.80, 'rgba(255, 178, 56, 0.56)');
      magmaGlow.addColorStop(1.0, 'rgba(130, 24, 10, 0.0)');
      ctx.fillStyle = magmaGlow;
      ctx.fillRect(0, horizonY - 40, w, 68);

      // Jagged volcanic basalt caldera ridges along horizon
      ctx.fillStyle = '#180608';
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 6) {
        const u = x / w;
        const crag = Math.abs(samplePeriodic(u, 7, 15, 29, 0.2, 2.4));
        const y = horizonY - 4 - crag * 18;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    } else if (world === 'trials') {
      // Emerald aurora curtains + obsidian citadel silhouette skyline
      for (const [baseY, amp, colA, colB] of [
        [200, 14, 'rgba(44, 230, 162, 0.28)', 'rgba(44, 230, 162, 0.0)'],
        [220, 10, 'rgba(92, 214, 255, 0.22)', 'rgba(20, 88, 96, 0.0)'],
      ] as [number, number, string, string][]) {
        for (let x = 0; x < w; x += 6) {
          const u = x / w;
          const waveY = baseY + Math.sin(u * TAU * 3 + 0.4) * amp + Math.cos(u * TAU * 6) * 4;
          const curtainH = 26 + Math.sin(u * TAU * 4 + 1.0) * 9;
          const ag = ctx.createLinearGradient(0, waveY - curtainH, 0, waveY + 14);
          ag.addColorStop(0, colB);
          ag.addColorStop(0.55, colA);
          ag.addColorStop(1, colB);
          ctx.fillStyle = ag;
          ctx.fillRect(x, waveY - curtainH, 7, curtainH + 14);
        }
      }

      ctx.fillStyle = '#071d20';
      for (let i = 0; i < 20; i++) {
        const cx = (i + 0.5) * (w / 20);
        const tw = 9 + ((i * 5) % 8);
        const th = 10 + ((i * 11) % 16);
        ctx.fillRect(cx - tw * 0.5, horizonY - th, tw, th + 18);
        ctx.beginPath();
        ctx.moveTo(cx - tw * 0.65, horizonY - th);
        ctx.lineTo(cx, horizonY - th - 11);
        ctx.lineTo(cx + tw * 0.65, horizonY - th);
        ctx.closePath();
        ctx.fill();
        if (i % 2 === 0) {
          ctx.fillStyle = 'rgba(44, 230, 162, 0.62)';
          ctx.fillRect(cx - 1.5, horizonY - th + 3, 3, 4);
          ctx.fillStyle = '#071d20';
        }
      }
    } else {
      // Stakes: luminous auroral streaks visible across upper-mid sky (y 186..236)
      for (const [baseY, amp, colA, colB] of [
        [204, 12, 'rgba(64, 242, 212, 0.24)', 'rgba(64, 242, 212, 0.0)'],
        [222, 10, 'rgba(116, 176, 255, 0.22)', 'rgba(148, 108, 255, 0.0)'],
      ] as [number, number, string, string][]) {
        for (let x = 0; x < w; x += 6) {
          const u = x / w;
          const waveY = baseY + Math.sin(u * TAU * 2 + 0.5) * amp + Math.cos(u * TAU * 5) * 4;
          const curtainH = 26 + Math.sin(u * TAU * 3 + 1.2) * 9;
          const ag = ctx.createLinearGradient(0, waveY - curtainH, 0, waveY + 14);
          ag.addColorStop(0, colB);
          ag.addColorStop(0.55, colA);
          ag.addColorStop(1, colB);
          ctx.fillStyle = ag;
          ctx.fillRect(x, waveY - curtainH, 7, curtainH + 14);
        }
      }

      // Distant sky-citadel silhouettes peeking from sapphire cloud sea
      ctx.fillStyle = '#0d1d42';
      for (let i = 0; i < 16; i++) {
        const cx = (i + 0.5) * (w / 16);
        const tw = 10 + ((i * 5) % 8);
        const th = 12 + ((i * 9) % 14);
        ctx.fillRect(cx - tw * 0.5, horizonY - th, tw, th + 16);
        ctx.beginPath();
        ctx.moveTo(cx - tw * 0.65, horizonY - th);
        ctx.lineTo(cx, horizonY - th - 10);
        ctx.lineTo(cx + tw * 0.65, horizonY - th);
        ctx.closePath();
        ctx.fill();
      }

      // Billowing sapphire cloud-sea bank along horizon (seamless wrap)
      const cloudCount = 36;
      for (let i = 0; i <= cloudCount; i++) {
        const cx = (i / cloudCount) * w;
        const r = 18 + ((i * 13) % 10);
        const cy = horizonY + 5 + Math.sin((i / cloudCount) * TAU * 4) * 4;
        const cg = ctx.createRadialGradient(cx, cy - 4, 2, cx, cy, r);
        cg.addColorStop(0, 'rgba(134, 192, 255, 0.48)');
        cg.addColorStop(0.55, 'rgba(66, 114, 188, 0.30)');
        cg.addColorStop(1, 'rgba(24, 52, 108, 0.0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Continue the horizon colour below the deck instead of exposing a hard void at gaps.
    if (world !== 'caves' || scenery) {
      const mist = ctx.createLinearGradient(0, horizonY - 16, 0, horizonY + 100);
      mist.addColorStop(0, 'transparent');
      mist.addColorStop(0.50, `#${theme.fogHex.toString(16).padStart(6, '0')}bf`);
      mist.addColorStop(1, `#${theme.bgHex.toString(16).padStart(6, '0')}`);
      ctx.fillStyle = mist;
      ctx.fillRect(0, horizonY - 16, w, h - horizonY + 16);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.skyTexCache[cacheKey] = tex;
    return tex;
  }

  private createMoonSurfaceTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const c = size * 0.5;

    const base = ctx.createRadialGradient(c * 0.85, c * 0.82, 10, c, c, c);
    base.addColorStop(0.0, '#ffffff');
    base.addColorStop(0.70, '#f4ebd8');
    base.addColorStop(0.95, '#d6c8ad');
    base.addColorStop(1.0, '#baa98c');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);

    // Subtle lunar maria patches
    for (const [mx, my, r, a] of [
      [96, 98, 44, 0.14],
      [152, 114, 38, 0.12],
      [118, 158, 34, 0.11],
      [164, 152, 26, 0.10],
    ]) {
      const mg = ctx.createRadialGradient(mx, my, 4, mx, my, r);
      mg.addColorStop(0, `rgba(110, 102, 128, ${a})`);
      mg.addColorStop(1, 'rgba(110, 102, 128, 0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle lunar craters (shaded basin + sunlit lower-right / upper-left rim)
    for (const [cx, cy, r] of [
      [84, 86, 15],
      [148, 82, 12],
      [116, 134, 19],
      [170, 128, 14],
      [92, 166, 11],
      [144, 174, 13],
      [68, 124, 9],
      [182, 98, 8],
    ]) {
      ctx.fillStyle = 'rgba(112, 102, 124, 0.22)';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 250, 240, 0.36)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx + 1.5, cy + 1.5, r - 1, 0.1, Math.PI * 1.15);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createMultiBandHaloTexture(outer: boolean): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const c = size * 0.5;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    if (outer) {
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.16)');
      grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.12)');
      grad.addColorStop(0.64, 'rgba(255, 255, 255, 0.18)');
      grad.addColorStop(0.78, 'rgba(255, 255, 255, 0.06)');
      grad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    } else {
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.72)');
      grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.36)');
      grad.addColorStop(0.46, 'rgba(255, 255, 255, 0.24)');
      grad.addColorStop(0.56, 'rgba(255, 255, 255, 0.30)');
      grad.addColorStop(0.74, 'rgba(255, 255, 255, 0.09)');
      grad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createSoftCloudTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const puffs: [number, number, number, number][] = [
      [118, 148, 86, 0.28],
      [196, 118, 108, 0.38],
      [278, 112, 116, 0.42],
      [356, 134, 96, 0.32],
      [414, 158, 74, 0.24],
      [238, 148, 102, 0.30],
    ];
    for (const [x, y, r, a] of puffs) {
      const grad = ctx.createRadialGradient(x, y - 6, 4, x, y, r);
      grad.addColorStop(0, `rgba(255, 255, 255, ${a})`);
      grad.addColorStop(0.52, `rgba(255, 255, 255, ${a * 0.44})`);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private buildNightSkyBackdrop(): void {
    // Expansive painted horizon sky dome + cratered moon + multi-band halo + drifting cloud strata
    this.skyDomeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.createSkyGradientTexture('manor'),
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      })
    );
    const skyDome = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(380, 36, 24)), this.skyDomeMat);
    skyDome.renderOrder = -3;
    this.nightSkyGroup.add(skyDome);

    const moonTex = this.createMoonSurfaceTexture();
    const moon = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(8.5, 28, 22)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff3cc, map: moonTex, fog: false }))
    );
    moon.position.set(35, 68, -255);
    moon.rotation.y = -0.25;

    const haloInner = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(58, 58)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x8cc2ff,
          map: this.createMultiBandHaloTexture(false),
          transparent: true,
          blending: THREE.AdditiveBlending,
          fog: false,
          depthWrite: false,
        })
      )
    );
    haloInner.position.set(35, 68, -256);

    const haloOuter = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(148, 148)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xa47dff,
          map: this.createMultiBandHaloTexture(true),
          transparent: true,
          blending: THREE.AdditiveBlending,
          fog: false,
          depthWrite: false,
        })
      )
    );
    haloOuter.position.set(35, 68, -257);

    this.skyMoonMesh = moon;
    this.skyHaloMesh = haloInner;
    this.skyHaloOuterMesh = haloOuter;
    this.nightSkyGroup.add(moon, haloInner, haloOuter);

    // Multi-depth drifting cloud strata (far high wisps, mid clouds, low horizon mist banks)
    const cloudTex = this.createSoftCloudTexture();
    const farCloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x6f58a4,
        map: cloudTex,
        transparent: true,
        opacity: 0.28,
        fog: false,
        depthWrite: false,
      })
    );
    const midCloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x836bb8,
        map: cloudTex,
        transparent: true,
        opacity: 0.40,
        fog: false,
        depthWrite: false,
      })
    );
    const lowCloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x5b428a,
        map: cloudTex,
        transparent: true,
        opacity: 0.30,
        fog: false,
        depthWrite: false,
      })
    );
    this.skyCloudMats = [farCloudMat, midCloudMat, lowCloudMat];

    const cloudSpecs: [number, number, number, number, number, number, number][] = [
      [-125, 68, -274, 150, 38, 1.9, 0],
      [-15, 74, -270, 160, 42, 2.2, 0],
      [115, 66, -266, 142, 36, 1.7, 0],
      [-86, 46, -236, 118, 34, 3.1, 1],
      [18, 52, -242, 128, 36, 3.6, 1],
      [110, 42, -228, 110, 32, 2.9, 1],
      [-160, 40, -230, 114, 34, 3.4, 1],
      [-110, 18, -196, 134, 26, 4.4, 2],
      [-10, 14, -190, 146, 28, 4.9, 2],
      [96, 20, -194, 132, 26, 4.2, 2],
    ];
    for (let i = 0; i < cloudSpecs.length; i++) {
      const [cx, cy, cz, sx, sy, spd, stratum] = cloudSpecs[i];
      const puff = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(sx, sy)), this.skyCloudMats[stratum]);
      puff.position.set(cx, cy, cz);
      puff.renderOrder = -1;
      this.skyClouds.push({ mesh: puff, speed: spd, baseY: cy, phase: i * 1.15, rangeX: 215 });
      this.nightSkyGroup.add(puff);
    }

    const starPos: number[] = [];
    for (let i = 0; i < 280; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const spreadX = Math.cos(a) * (65 + (i % 155));
      const spreadY = 18 + ((i * 23) % 105);
      const spreadZ = -135 - ((i * 31) % 145);
      starPos.push(spreadX, spreadY, spreadZ);
    }
    const starGeo = this.trackGeo(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    this.skyStarsMat = this.trackMat(
      new THREE.PointsMaterial({ color: 0xdcecff, size: 0.38, transparent: true, opacity: 0.65, fog: false })
    );
    const stars = new THREE.Points(starGeo, this.skyStarsMat);
    this.nightSkyGroup.add(stars);
    this.nightSkyGroup.visible = true;
  }

  private applyWorldTheme(world: WorldId, sceneryId: SceneryId = 'original'): void {
    const scenery = getSceneryForWorld(world, sceneryId);
    const theme = getSceneryTheme(world, sceneryId);
    this.scene.background = new THREE.Color(theme.bgHex);
    this.scene.fog = new THREE.Fog(theme.fogHex, theme.fogNear, theme.fogFar);
    this.hemiLight.color.setHex(theme.hemiSky);
    this.hemiLight.groundColor.setHex(theme.hemiGround);
    this.hemiLight.intensity = theme.hemiIntensity * 0.62;
    this.dirLight.color.setHex(theme.dirColor);
    this.dirLight.intensity = theme.dirIntensity * 1.12;
    this.fillLight.color.setHex(theme.accentLight);

    this.nightSkyGroup.visible = true;
    this.ambientWorldFx.points.visible = !this.save.reducedScenery;
    this.ambientWorldFx.configureWorld(world, 0, scenery?.id);
    if (this.skyDomeMat) {
      this.skyDomeMat.map = this.createSkyGradientTexture(world, sceneryId);
      this.skyDomeMat.needsUpdate = true;
    }
    const sun = sceneryId === 'sunset-harbor' || sceneryId === 'rose-garden' || sceneryId === 'sand-ruins';
    const visible = theme.hasMoon || sun;
    const height = sun ? 37 : this.showcaseGroup.visible ? 47 : 68;
    if (this.skyMoonMesh) {
      this.skyMoonMesh.visible = visible;
      this.skyMoonMesh.position.y = height;
      this.skyMoonMesh.scale.setScalar(sun ? 1.85 : this.showcaseGroup.visible ? 1 : 1.4);
      const moonMat = this.skyMoonMesh.material as THREE.MeshBasicMaterial;
      moonMat.color.setHex(sun ? 0xffdb8a : theme.moonColor).multiplyScalar(sun ? 4 : 1.15);
    }
    if (this.skyHaloMesh) {
      this.skyHaloMesh.visible = visible;
      this.skyHaloMesh.position.y = height;
      (this.skyHaloMesh.material as THREE.MeshBasicMaterial).color.setHex(sun ? 0xffba71 : theme.moonHaloColor);
    }
    if (this.skyHaloOuterMesh) {
      this.skyHaloOuterMesh.visible = visible;
      this.skyHaloOuterMesh.position.y = height;
      (this.skyHaloOuterMesh.material as THREE.MeshBasicMaterial).color.setHex(
        sun ? 0xff8f60 : theme.moonHaloColor
      );
    }
    if (this.skyCloudMats.length === 3) {
      if (scenery) {
        for (let i = 0; i < this.skyCloudMats.length; i++) {
          this.skyCloudMats[i].color.setHex(theme.fogHex);
          this.skyCloudMats[i].opacity = 0.16 + i * 0.04;
        }
      } else if (world === 'caves') {
        this.skyCloudMats[0].color.setHex(0x6e251e);
        this.skyCloudMats[1].color.setHex(0x9c3620);
        this.skyCloudMats[2].color.setHex(0xc44c1c);
        this.skyCloudMats[0].opacity = 0.24;
        this.skyCloudMats[1].opacity = 0.34;
        this.skyCloudMats[2].opacity = 0.28;
      } else if (world === 'stakes') {
        this.skyCloudMats[0].color.setHex(0x596d80);
        this.skyCloudMats[1].color.setHex(0x7c91a4);
        this.skyCloudMats[2].color.setHex(0x9dabb7);
        this.skyCloudMats[0].opacity = 0.30;
        this.skyCloudMats[1].opacity = 0.42;
        this.skyCloudMats[2].opacity = 0.36;
      } else if (world === 'trials') {
        this.skyCloudMats[0].color.setHex(0x4a6260);
        this.skyCloudMats[1].color.setHex(0x718b80);
        this.skyCloudMats[2].color.setHex(0x9ba99b);
        this.skyCloudMats[0].opacity = 0.26;
        this.skyCloudMats[1].opacity = 0.38;
        this.skyCloudMats[2].opacity = 0.30;
      } else {
        this.skyCloudMats[0].color.setHex(0x566674);
        this.skyCloudMats[1].color.setHex(0x7b8792);
        this.skyCloudMats[2].color.setHex(0x454e59);
        this.skyCloudMats[0].opacity = 0.28;
        this.skyCloudMats[1].opacity = 0.40;
        this.skyCloudMats[2].opacity = 0.30;
      }
    }
    if (this.skyStarsMat) {
      this.skyStarsMat.color.setHex(theme.starColor);
      this.skyStarsMat.opacity = sun ? 0.05 : world === 'caves' ? 0.18 : 0.65;
    }
  }

  enterMenuScreen(target: 'MENU' | 'SHOP' | 'LEVELS'): void {
    this.practice = null;
    this.failurePractice = null;
    this.pendingFailurePractice = null;
    this.failureReturn = null;
    this.failureHistory.clear();
    this.activeDaily = null;
    this.dailyBestAtStart = null;
    this.dailyDistancePassed = false;
    this.screen = target;
    this.hitstopTimer = 0;
    this.resumeRampTimer = 0;
    this.slowMoRealTimer = 0;
    this.shakeTimer = 0;
    this.shakeMag = 0;
    this.countdownTimer = 0;
    this.countdownLastBeat = 0;
    this.hasDangerCue = false;
    this.activeContextualHint = '';
    this.endlessMilestoneText = '';
    this.endlessMilestoneTimer = 0;
    this.lastKillerTrap = undefined;
    this.loop.timeScale = 1.0;
    this.loop.setRenderFps(30);
    this.loop.resetClock();
    this.input.reset();
    this.sound.setPaused(false);
    this.sound.setChronoActive(false);
    this.sound.stopBgm();
    this.trackRenderer.clear();
    this.deathSystem.clear();
    this.parkourFx.clear();
    this.showcaseGroup.visible = true;
    this.fredAvatar.setVisible(true);
    this.fredAvatar.setSkin(this.save.equippedSkin);
    this.fredAvatar.resetShowcaseYaw();
    this.fredAvatar.root.position.set(0, 0, 0);
    this.fredAvatar.root.rotation.set(0, 0, 0);
    this.grimmyVisual.root.visible = target === 'MENU';
    this.applyWorldTheme('manor');
    this.hooks.onScreenChange(target);
    this.frameShopPreview();
    this.pushHud(true);
  }

  previewSkin(skin: SkinId): void {
    this.fredAvatar.setSkin(skin);
    this.fredAvatar.triggerSkinReaction();
  }

  flipShopAvatar(): void {
    this.fredAvatar.flipShowcaseView();
  }

  syncSaveAndSkin(): void {
    persistSaveData(this.save);
    this.fredAvatar.setSkin(this.save.equippedSkin);
    if (this.screen === 'SHOP') {
      this.fredAvatar.triggerSkinReaction();
    }
    this.hooks.onSaveChanged(this.save);
    this.pushHud(true);
  }

  getSelectedScenery(world: WorldId): SceneryId {
    return getSceneryForWorld(world, this.save.sceneryByWorld?.[world])?.id ?? 'original';
  }

  selectScenery(world: WorldId, id: SceneryId): void {
    if (id !== 'original' && !getSceneryForWorld(world, id)) return;
    this.save.sceneryByWorld ??= {};
    if (id === 'original') delete this.save.sceneryByWorld[world];
    else this.save.sceneryByWorld[world] = id;
    persistSaveData(this.save);
  }

  toggleMildMode(): void {
    this.save.mildMode = !this.save.mildMode;
    persistSaveData(this.save);
    this.hooks.onSaveChanged(this.save);
    this.hooks.onToast(
      this.save.mildMode ? '🧸 已开启温和喜剧模式（无血腥）' : '💀 已恢复经典卡通暗黑模式',
      this.save.mildMode ? 'green' : 'red'
    );
    this.pushHud(true);
  }

  setMildMode(enabled: boolean): void {
    this.save.mildMode = enabled;
    persistSaveData(this.save);
    this.hooks.onSaveChanged(this.save);
    this.pushHud(true);
  }

  toggleMute(): void {
    this.save.muted = !this.save.muted;
    this.sound.setMuted(this.save.muted);
    persistSaveData(this.save);
    this.hooks.onSaveChanged(this.save);
    this.hooks.onToast(this.save.muted ? '🔇 已静音' : '🔊 音效与配乐已开启', 'cyan');
    this.pushHud(true);
  }

  public applyUserPreferences(prefs: UserPreferences): void {
    this.cameraShakeEnabled = prefs.cameraShake;
    this.startCountdownEnabled = prefs.startCountdown;
    this.sound.setBgmVolume(prefs.bgmVolume);
    this.sound.setSfxVolume(prefs.sfxVolume);
    if (!this.cameraShakeEnabled) {
      this.shakeTimer = 0;
      this.shakeMag = 0;
    }
    if (this.screen === 'PLAYING' || this.screen === 'PAUSED') {
      this.pushHud(true);
    }
  }

  public triggerVirtualInput(action: 'left' | 'right' | 'jump' | 'slide', active: boolean): void {
    if (!active) {
      this.input.setVirtualState(action, false);
      return;
    }
    if (this.screen === 'PLAYING') {
      this.input.setVirtualState(action, true);
    }
  }

  toggleGraphicsQuality(): void {
    const next: GraphicsQuality = (this.save.graphicsQuality ?? 'high') === 'high' ? 'medium' : 'high';
    this.applyGraphicsQuality(next, true);
  }

  private applyGraphicsQuality(quality: GraphicsQuality, notify: boolean): void {
    this.save.graphicsQuality = quality;
    const isHigh = quality === 'high';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isHigh ? 2 : 1));
    this.renderer.shadowMap.enabled = isHigh;
    this.dirLight.castShadow = isHigh;
    this.ambientWorldFx.setQuality(quality);
    if (notify) {
      persistSaveData(this.save);
      this.hooks.onSaveChanged(this.save);
      this.hooks.onToast(isHigh ? '✨ 已切换高画质（完整阴影与粒子）' : '⚡ 已切换流畅画质（优先高帧率）', 'cyan');
      this.pushHud(true);
    }
  }

  startRun(mode: GameMode, world: WorldId, stage = 1, options: { reuseRoute?: boolean; practice?: PracticeCourse; daily?: DailyChallengeDescriptor; failurePractice?: FailurePracticeSession } = {}): void {
    if (!this.trackReady) {
      this.hooks.onToast('正在准备赛道，请稍候…', 'cyan');
      return;
    }
    this.practice = options.practice ?? null;
    this.failurePractice = options.failurePractice ?? null;
    this.pendingFailurePractice = null;
    this.failureHistory.clear();
    if (!this.failurePractice) this.failureReturn = null;
    this.activeDaily = options.daily ? Object.freeze({ ...options.daily }) : null;
    this.dailyBestAtStart = captureDailyBest(this.save, this.activeDaily);
    this.dailyDistancePassed = false;
    this.practiceSegmentIndex = 0;
    this.sound.unlock();
    const prefs = this.save.preferences ?? DEFAULT_USER_PREFERENCES;
    this.cameraShakeEnabled = prefs.cameraShake;
    this.startCountdownEnabled = Boolean(this.activeDaily) || prefs.startCountdown;
    this.sound.setBgmVolume(prefs.bgmVolume);
    this.sound.setSfxVolume(prefs.sfxVolume);
    this.mode = mode;
    this.world = world;
    this.stage = stage;
    const dailyPractice = this.failurePractice && this.failureReturn?.daily;
    this.activeScenery = this.practice || this.activeDaily || dailyPractice ? 'original' : this.getSelectedScenery(world);

    const lvl = mode === 'adventure' ? getAdventureLevel(world, stage) : undefined;
    this.levelName = this.failurePractice ? `专项短练 · 失败点 ${Math.floor(this.failurePractice.failureDistance)} m` : this.activeDaily ? `每日挑战 · ${WORLD_META[world].name}` : this.practice ? `操作训练 · ${this.practice.title}` : lvl ? `${WORLD_META[world].name} · ${stage}关 ${lvl.name}` : `${WORLD_META[world].name} · 无尽生存`;
    const scenery = getSceneryForWorld(world, this.activeScenery);
    if (scenery) this.levelName = `${scenery.name} · ${this.levelName}`;
    const courseLength = this.activeDaily?.lengthMeters ?? lvl?.lengthMeters;
    this.targetDistance = this.failurePractice?.finishDistance ?? (this.practice ? PRACTICE_LENGTH : courseLength ? getAdventureFinishDistance(courseLength) : 0);

    this.showcaseGroup.visible = false;
    this.trackRenderer.clear();
    this.trackRenderer.setScenery(this.activeScenery);
    this.trackRenderer.reducedScenery = this.save.reducedScenery === true;
    this.deathSystem.clear();
    this.parkourFx.clear();
    this.reaperWave.reset(stage >= 3 || mode === 'endless' ? 5.2 : 6.8,
      this.activeDaily ? createSeededRandom(this.activeDaily.attackSeed) : Math.random);
    this.styleCombo.reset();
    this.wallFxCooldown = 0;
    this.footstepTimer = 0.22;
    this.prevStridePhase = -1;
    this.footstepToggle = -1;
    this.wallScrapeSfxCooldown = 0;
    this.slideFrictionSfxCooldown = 0;
    this.coinStreakCount = 0;
    this.coinStreakResetTimer = 0;
    this.fovPunch = 0;
    this.hitstopTimer = 0;
    this.resumeRampTimer = 0;
    this.shakeTimer = 0;
    this.shakeMag = 0;
    this.introTauntTimer = 1.8;
    this.bossFlyoverTimer = 0;
    this.bossFlyoverTriggered = false;
    this.grimmyFlybyTimer = 0;
    this.grimmyFlybyCooldown = 12.5;
    this.grimmyFlybySide = 1;
    this.grimmyCloseWarnCooldown = 2.5;
    if (!this.practice && !this.failurePractice && !this.activeDaily) {
      this.save.lastPlayed = { mode, world, stage };
      persistSaveData(this.save);
      this.hooks.onSaveChanged(this.save);
    }
    this.applyWorldTheme(world, this.activeScenery);

    const isEndless = mode === 'endless';
    const endlessProf = ENDLESS_SPEED_PROFILE[world];
    this.endlessTierReached = 1;
    this.reviveUsedInRun = false;
    this.trapAnimClock = 0;
    this.physics = new ParkourPhysics(
      this.getRunSkills(),
      this.practice ? 10 : lvl?.baseSpeed ?? endlessProf.base,
      this.practice ? 10 : lvl?.maxSpeed ?? endlessProf.max,
      isEndless
    );
    this.grimmyChaser = new GrimmyChaser(this.getRunSkills().fastRecovery);
    const routeSeed = this.activeDaily?.seed ?? (this.practice || this.failurePractice ? 1 : this.runRoute.begin(mode, world, stage, options.reuseRoute));
    this.generator = new TrackGenerator({
      mode,
      world,
      stage,
      seed: routeSeed,
      targetLengthMeters: this.activeDaily?.lengthMeters,
    });

    this.runSkullies = 0;
    // The same seeded course gives a stable full-course denominator, independent of render lookahead.
    const ratingGenerator = mode === 'adventure' && lvl && !this.practice && !this.failurePractice
      ? new TrackGenerator({ mode, world, stage, seed: routeSeed, targetLengthMeters: this.activeDaily?.lengthMeters })
      : null;
    this.totalCoinsSpawnedInRun = ratingGenerator && lvl
      ? countAdventureCoins(() => ratingGenerator.nextSegment(), courseLength ?? lvl.lengthMeters)
      : 0;
    this.runCoinsHit = 0;
    this.goldCoinsHit = 0;
    this.silverCoinsHit = 0;
    this.runStumbles = 0;
    this.runTricksCount = 0;
    this.lastKillerTrap = undefined;
    this.hasDangerCue = false;
    this.activeContextualHint = '';
    this.endlessMilestoneText = '';
    this.endlessMilestoneTimer = 0;
    this.previousBestEndlessAtStart = isEndless ? (this.save.bestEndlessDistance[world] ?? 0) : 0;
    this.endlessNewBestCelebrated = false;
    const rollBounty = (this.stage + routeSeed) % 3;
    if (rollBounty === 0) {
      this.bountyKind = 'tricks';
      this.bountyTarget = 3;
      this.bountyReward = 60;
    } else if (rollBounty === 1) {
      this.bountyKind = 'coins';
      this.bountyTarget = 22;
      this.bountyReward = 55;
    } else {
      this.bountyKind = 'clean';
      this.bountyTarget = 260;
      this.bountyReward = 70;
    }
    this.bountyDone = false;
    this.nextMilestoneDist = 250;
    this.runElapsed = 0;
    this.victoryElapsed = 0;
    this.announcedSegments.clear();
    this.smoothRoofBlend = 0;
    this.camInitialized = false;
    this.camSmoothZOffset = 7.25;
    this.camSlideDip = 0;
    this.slowMoRealTimer = 0;
    this.pendingSummary = null;
    this.summaryShown = false;

    if (this.failurePractice) {
      const checkpoint = this.failurePractice.checkpoint;
      this.physics = this.failurePractice.createPlayer();
      this.runElapsed = checkpoint.elapsed;
      this.trapAnimClock = checkpoint.trapClock;
      for (const spec of checkpoint.segments) this.trackRenderer.mountSegment(structuredClone(spec));
      restoreFailureTraps(this.trackRenderer.activeSegments, checkpoint);
    } else {
      // Pre-generate 9 segments (216m panoramic lookahead).
      for (let i = 0; i < 9; i++) this.spawnNextSegment();
    }

    this.fredAvatar.setVisible(true);
    this.fredAvatar.setSkin(this.save.equippedSkin);
    this.fredAvatar.setFacingForGameplay(true);
    this.fredAvatar.root.position.set(this.physics.x, this.physics.y, this.physics.z);
    this.grimmyVisual.resetForRun(0);
    if (this.practice || this.failurePractice) this.grimmyVisual.root.visible = false;

    if (this.startCountdownEnabled && !this.failurePractice) {
      this.countdownTimer = this.countdownDuration;
      this.countdownLastBeat = 3;
      // Elevated opening swoop angle that eases smoothly behind Fred during 3-2-1 countdown
      this.camSmoothX = 1.35;
      this.camSmoothY = 5.15;
      this.camSmoothZOffset = 9.85;
      this.camSmoothLookX = 0.25;
      this.camSmoothLookY = 1.35;
      this.camSmoothRoll = 0.04;
      this.camInitialized = true;
      this.camera.fov = 59;
      this.camera.updateProjectionMatrix();
    } else {
      this.countdownTimer = 0;
      this.countdownLastBeat = 0;
    }

    this.input.reset();
    this.loop.timeScale = 1.0;
    this.loop.setRenderFps(0);
    this.loop.resetClock();
    this.screen = 'PLAYING';
    if (this.camera.view?.enabled) this.frameShopPreview();
    this.sound.setPaused(false);
    this.sound.setDangerLevel(0);
    this.sound.setChronoActive(false);
    this.sound.startBgm(world);
    if (this.startCountdownEnabled && !this.failurePractice) {
      this.sound.playCountdownTick(false);
    } else {
      if (!this.practice && !this.failurePractice) this.sound.playGrimmyLaugh();
    }
    this.hooks.onScreenChange('PLAYING');
    this.pushHud(true);
  }

  private applyStyleReward(reward: StyleTrickReward): void {
    this.runTricksCount++;
    const mult = (this.physics?.doubleCoinsTimer ?? 0) > 0 ? 2 : 1;
    const earned = reward.bonusSkullies * mult;
    if (!this.activeDaily) this.runSkullies += earned;
    if (reward.pushbackMeters > 0 && this.grimmyChaser) {
      this.grimmyChaser.onStylePushback(reward.pushbackMeters);
      if (reward.pushbackMeters >= 0.8 || reward.tierUp) {
        this.grimmyVisual.triggerRecoil(0.55);
      }
    }
    if (reward.kind === 'near_miss') {
      this.fovPunch = Math.min(4.8, this.fovPunch + 3.2);
      this.sound.playNearMiss(reward.multiplier);
      if (this.physics) {
        this.parkourFx.emitNearMissArc(this.physics.x, this.physics.y, this.physics.z);
      }
      this.input.rumble(75, 0.22, 0.35);
    } else {
      this.fovPunch = Math.min(4.2, this.fovPunch + (reward.tierUp ? 2.0 : 1.1));
      this.sound.playTrickChime(reward.multiplier, reward.tierUp);
      if (this.physics) {
        this.parkourFx.emitTrickBurst(this.physics.x, this.physics.y, this.physics.z, reward.kind);
      }
      this.input.rumble(45, 0.12, 0.22);
    }
    if (this.physics) {
      const shortTag = reward.label.replace(/\s*\+\d+💀/, '');
      this.spawnWorldPopup(this.physics.x, this.physics.y + 2.05, this.physics.z, this.activeDaily ? shortTag : `${shortTag} +${earned}💀`, 'cyan');
    }
    if (reward.tierUp && reward.multiplier >= 1.5) {
      this.hooks.onToast(`🔥 特技连击 ×${reward.multiplier.toFixed(1)}！震退死神！`, 'gold');
    }
  }

  private spawnWorldPopup(
    worldX: number,
    worldY: number,
    worldZ: number,
    text: string,
    accent: 'gold' | 'cyan' | 'red' | 'green' = 'gold'
  ): void {
    if (!this.hooks.onFloatingPopup) return;
    this.tmpProjVec.set(worldX, worldY, worldZ).project(this.camera);
    if (this.tmpProjVec.z > 1) return;
    const xPct = Math.max(12, Math.min(88, (this.tmpProjVec.x * 0.5 + 0.5) * 100));
    const yPct = Math.max(14, Math.min(82, (-this.tmpProjVec.y * 0.5 + 0.5) * 100));
    this.hooks.onFloatingPopup(xPct, yPct, text, accent);
  }

  private getBountyLabel(): string {
    if (this.activeDaily) return `每日 ${this.activeDaily.dateKey} · 统一装备`;
    if (this.bountyDone) return `🎯 赏金已达成 +${this.bountyReward}💀`;
    if (this.bountyKind === 'tricks') {
      return `🎯 特技 ${Math.min(this.bountyTarget, this.runTricksCount)}/${this.bountyTarget} (+${this.bountyReward}💀)`;
    }
    if (this.bountyKind === 'coins') {
      return `🎯 集币 ${Math.min(this.bountyTarget, this.runCoinsHit)}/${this.bountyTarget} (+${this.bountyReward}💀)`;
    }
    const cleanDist = this.runStumbles === 0 ? Math.floor(this.physics?.distance ?? 0) : 0;
    return this.runStumbles === 0
      ? `🎯 零失误 ${Math.min(this.bountyTarget, cleanDist)}/${this.bountyTarget}m (+${this.bountyReward}💀)`
      : `🎯 无伤赏金已失效`;
  }

  private checkBountyProgress(): void {
    if (this.activeDaily) return;
    if (this.bountyDone || !this.physics) return;
    let ok = false;
    if (this.bountyKind === 'tricks' && this.runTricksCount >= this.bountyTarget) ok = true;
    else if (this.bountyKind === 'coins' && this.runCoinsHit >= this.bountyTarget) ok = true;
    else if (this.bountyKind === 'clean' && this.runStumbles === 0 && this.physics.distance >= this.bountyTarget) ok = true;

    if (ok) {
      this.bountyDone = true;
      this.runSkullies += this.bountyReward;
      this.sound.playShopBuy();
      this.hooks.onToast(`🎯 局内赏金完成！额外奖励 +${this.bountyReward} 骷髅币`, 'gold');
      this.spawnWorldPopup(this.physics.x, this.physics.y + 2.35, this.physics.z, `🎯 +${this.bountyReward}💀`, 'gold');
    }
  }

  public usePocketConsumable(itemId: Extract<ConsumableId, 'chrono_charm' | 'rocket_start'>): void {
    if (this.practice || this.failurePractice || this.activeDaily || this.screen !== 'PLAYING' || !this.physics || this.countdownTimer > 0) return;

    if (itemId === 'chrono_charm') {
      if (this.physics.chronoTimer > 2.0) {
        this.hooks.onToast('⏳ 时空沙漏效果仍在生效中！', 'cyan');
        return;
      }
      if (!consumePocketItem(this.save, 'chrono_charm')) {
        this.hooks.onToast('⏳ 随身时空沙漏已用完，可在商店补充！', 'red');
        return;
      }
      this.physics.triggerPowerup('chrono_hourglass');
      this.sound.playPowerup('chrono_hourglass');
      this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y + 0.6, this.physics.z, 10, 'cyan');
      this.hooks.onToast('⏳ 随身时空沙漏启动！全场机关减速 6 秒！', 'cyan');
      this.spawnWorldPopup(this.physics.x, this.physics.y + 2.2, this.physics.z, '⏳ 机关缓速 6s!', 'cyan');
      this.hooks.onSaveChanged(this.save);
      this.pushHud(true);
      return;
    }

    if (!consumePocketItem(this.save, 'rocket_start')) {
      this.hooks.onToast('🚀 破障爆破手雷已用完，可在商店补充！', 'red');
      return;
    }
    this.physics.triggerPowerup('shockwave_bomb');
    this.physics.furyDashTimer = Math.max(this.physics.furyDashTimer, 2.8);
    this.physics.boostTimer = Math.max(this.physics.boostTimer, 2.8);
    this.triggerShockwaveClear(PHYSICS.SHOCKWAVE_RANGE_M);
    this.sound.playPowerup('shockwave_bomb');
    this.hooks.onToast('🚀 破障爆破手雷引爆！前方清场 + 2.8s 暴走冲锋！', 'gold');
    this.hooks.onSaveChanged(this.save);
    this.pushHud(true);
  }

  private triggerShockwaveClear(rangeMeters: number): void {
    if (!this.physics || !this.grimmyChaser) return;
    const smashed = this.trackRenderer.shatterTrapsAhead(this.physics.z, rangeMeters);
    this.parkourFx.emitShockwaveBlast(this.physics.x, this.physics.y + 0.4, this.physics.z);
    this.fovPunch = Math.min(5.6, this.fovPunch + 3.8);
    this.triggerHitstop(0.036, 0.14);
    this.triggerShake(0.28, 0.34);
    this.input.rumble(180, 0.55, 0.85);
    this.grimmyChaser.onStylePushback(2.8);
    this.grimmyVisual.triggerRecoil(0.75);
    this.sound.playGrimmyRecoil();
    if (smashed.length > 0) {
      const reward = smashed.length * 3;
      if (!this.activeDaily && !this.failurePractice) this.runSkullies += reward;
      for (let i = 0; i < Math.min(6, smashed.length); i++) {
        this.parkourFx.emitExplosionBurst(smashed[i].x, smashed[i].y, smashed[i].z);
      }
      this.spawnWorldPopup(
        this.physics.x,
        this.physics.y + 2.2,
        this.physics.z,
        this.activeDaily || this.failurePractice ? `💥 震碎 ${smashed.length} 机关` : `💥 震碎 ${smashed.length} 机关 +${reward}💀`,
        'gold'
      );
    } else {
      this.spawnWorldPopup(this.physics.x, this.physics.y + 2.2, this.physics.z, '💥 雷霆冲击波!', 'gold');
    }
  }

  private tryAutoReviveTotem(sourceTrap?: TrapKind): boolean {
    if (this.activeDaily || this.practice || this.failurePractice) return false;
    if (!this.physics || !this.grimmyChaser || this.reviveUsedInRun) return false;
    const totems = this.save.consumables?.revive_totem ?? 0;
    if (totems <= 0 || !consumePocketItem(this.save, 'revive_totem')) return false;

    this.reviveUsedInRun = true;
    this.physics.reviveFromFatal();
    const smashed = this.trackRenderer.shatterTrapsAhead(this.physics.z, 22);
    if (smashed.length > 0) {
      this.runSkullies += smashed.length * 3;
    }
    this.grimmyChaser.onStylePushback(Math.max(0, 8.5 - this.grimmyChaser.distance));
    this.sound.playReviveTotem();
    this.fredAvatar.triggerImpulse(1.26, 2.0);
    this.fovPunch = Math.min(5.2, this.fovPunch + 3.4);
    this.triggerHitstop(0.055, 0.08);
    this.triggerShake(0.32, 0.34);
    this.parkourFx.emitReviveBurst(this.physics.x, this.physics.y, this.physics.z);
    this.input.rumble(220, 0.70, 0.90);
    const reasonTag = sourceTrap ? '破解必死机关' : '深渊起死回生';
    this.hooks.onToast(`💖 不死图腾显灵（${reasonTag}）！满血复活 2.4 秒无敌！`, 'gold');
    this.spawnWorldPopup(this.physics.x, this.physics.y + 2.4, this.physics.z, '💖 图腾复活!', 'gold');
    this.hooks.onSaveChanged(this.save);
    this.pushHud(true);
    return true;
  }

  restartRun(): void {
    if (this.failurePractice) {
      // Manual restart begins a fresh three-pass attempt; automatic passes keep their streak.
      this.failurePractice.streak = 0;
      this.failurePractice.complete = false;
      this.startRun(this.mode, this.world, this.stage, { failurePractice: this.failurePractice });
      return;
    }
    if (this.activeDaily) {
      this.startDailyChallenge(this.activeDaily);
      return;
    }
    if (this.practice) {
      if (this.practice.complete) this.startPractice();
      else {
        this.practice.resetAttempt();
        this.startRun('adventure', 'manor', 1, { practice: this.practice });
      }
      return;
    }
    this.startRun(this.mode, this.world, this.stage, { reuseRoute: true });
  }

  public startNewRoute(): void {
    if (this.failurePractice) { this.returnToFullRun(); return; }
    if (this.activeDaily) {
      this.startDailyChallenge(this.activeDaily);
      return;
    }
    this.startRun(this.mode, this.world, this.stage);
  }

  public startPractice(): void {
    this.startRun('adventure', 'manor', 1, { practice: new PracticeCourse() });
  }

  public startFailurePractice(): void {
    if (this.screen !== 'DEAD' || !this.pendingFailurePractice) return;
    this.failureReturn = { mode: this.mode, world: this.world, stage: this.stage, daily: this.activeDaily };
    this.startRun(this.mode, this.world, this.stage, { failurePractice: this.pendingFailurePractice });
    this.hooks.onToast('复练刚才的机关：连续三次无伤通过。练习不计成绩，随时可返回完整原路线。', 'cyan');
  }

  public returnToFullRun(): void {
    const origin = this.failureReturn;
    if (!origin) return;
    if (origin.daily) this.startDailyChallenge(origin.daily);
    else this.startRun(origin.mode, origin.world, origin.stage, { reuseRoute: true });
  }

  public startDailyChallenge(descriptor = getDailyChallenge()): void {
    this.startRun('adventure', descriptor.world, descriptor.stage, { daily: descriptor });
  }

  private getRunSkills(): SkillLevels {
    if (this.failurePractice) return this.failurePractice.checkpoint.player.skills;
    return this.activeDaily || this.practice ? { ...DAILY_SKILLS } : this.save.skills;
  }

  private settleRun(summary: RunSummary): RunSummary {
    if (this.failurePractice || this.practice) return { ...summary, skulliesCollected: 0, bonusSkullies: 0,
      achievementBonus: 0, walletCredit: 0, starsEarned: 0, isNewBest: false };
    if (!this.activeDaily) return recordRunResult(this.save, summary);
    const daily = recordDailyChallengeResult(this.save, this.activeDaily, {
      completed: summary.victory,
      distance: summary.victory ? this.activeDaily.finishDistance : summary.distance,
      coins: (summary.silverCoinsHit ?? 0) + (summary.goldCoinsHit ?? 0),
      stumbles: summary.runStumbles ?? 0, maxCombo: summary.maxCombo ?? 0,
    });
    return { ...summary, skulliesCollected: 0, bonusSkullies: daily.firstClearReward,
      starsEarned: 0, isNewBest: daily.isNewBest, walletCredit: daily.walletCredit,
      bountyLabel: undefined, bountyCompleted: false, dailyChallenge: daily };
  }

  nextAdventureStage(): void {
    const maxStages = getWorldStageCount(this.world);
    if (this.stage < maxStages) {
      this.startRun('adventure', this.world, this.stage + 1);
    } else if (this.world === 'manor') {
      this.startRun('adventure', 'caves', 1);
    } else if (this.world === 'caves') {
      this.startRun('adventure', 'stakes', 1);
    } else if (this.world === 'stakes') {
      this.startRun('adventure', 'trials', 1);
    } else {
      this.enterMenuScreen('LEVELS');
    }
  }

  togglePause(): void {
    if (this.failurePractice?.complete) { this.returnToFullRun(); return; }
    if (this.practice?.complete) {
      this.enterMenuScreen('MENU');
      return;
    }
    if (this.screen === 'PLAYING') {
      this.screen = 'PAUSED';
      this.hitstopTimer = 0;
      this.resumeRampTimer = 0;
      this.loop.timeScale = 0;
      this.loop.setRenderFps(15);
      this.input.reset();
      this.sound.stopBgm();
      this.sound.setPaused(true);
      this.hooks.onScreenChange('PAUSED');
      this.pushHud(true);
    } else if (this.screen === 'PAUSED') {
      this.screen = 'PLAYING';
      this.hitstopTimer = 0;
      this.resumeRampTimer = 0.48;
      this.loop.timeScale = 0.28;
      this.loop.setRenderFps(0);
      this.loop.resetClock();
      this.input.reset();
      this.sound.setPaused(false);
      this.sound.startBgm(this.world);
      this.hooks.onToast('▶ 继续冲刺！', 'cyan');
      this.hooks.onScreenChange('PLAYING');
      this.pushHud(true);
    }
  }

  private setDirShadowExtent(halfExtent: number): void {
    const wantShowcase = halfExtent < 15;
    if (this.showcaseShadowFrustum === wantShowcase) return;
    this.showcaseShadowFrustum = wantShowcase;
    this.dirLight.shadow.camera.left = -halfExtent;
    this.dirLight.shadow.camera.right = halfExtent;
    this.dirLight.shadow.camera.top = halfExtent;
    this.dirLight.shadow.camera.bottom = -halfExtent;
    this.dirLight.shadow.camera.updateProjectionMatrix();
  }

  private enableArchitecturalShadowCasters(group: THREE.Group): void {
    group.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      if (!mesh.geometry) return;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || m.transparent || m.blending === THREE.AdditiveBlending) return;
      }

      if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
        const inst = mesh as THREE.InstancedMesh;
        inst.computeBoundingBox();
        if (!inst.boundingBox) return;
        this.tmpShadowBox.copy(inst.boundingBox);
      } else {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        if (!mesh.geometry.boundingBox) return;
        mesh.updateWorldMatrix(true, false);
        this.tmpShadowBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      }

      const b = this.tmpShadowBox;
      const sizeZ = b.max.z - b.min.z;
      // Exclude far background towers/cliffs, flat floor slabs, and continuous ceiling slabs
      if (b.min.x < -11.8 || b.max.x > 11.8) return;
      if (b.max.y <= 0.65) return;
      if (b.min.y > 11.2 && sizeZ > 8.0) return;

      mesh.castShadow = true;
    });
  }

  private spawnNextSegment(): void {
    if (!this.generator) return;
    const spec = this.practice ? this.practice.segment(this.practiceSegmentIndex++) : this.generator.nextSegment();
    if (this.mode === 'adventure' && !this.practice) {
      // Remove unreachable coins from the rendered course too, keeping numerator and denominator identical.
      spec.coins = getRatedCoins(spec, this.targetDistance);
    } else {
      this.totalCoinsSpawnedInRun += spec.coins.length;
    }
    this.trackRenderer.mountSegment(spec);
    const mounted = this.trackRenderer.activeSegments[this.trackRenderer.activeSegments.length - 1];
    if (mounted) {
      this.enableArchitecturalShadowCasters(mounted.group);
    }
  }

  private fixedUpdatePractice(dt: number): void {
    const practice = this.practice;
    const player = this.physics;
    if (!practice || !player || practice.complete) return;
    const outcome = player.step(dt, this.input.consumeFrame(), {
      hasFloor: true, hasLeftWall: true, hasRightWall: true, floorY: 0,
      standingBlocked: this.isStandingBlockedNextStep(player, dt),
    });
    const previouslySatisfied = practice.satisfied;
    practice.observe({ x: player.x, action: player.action, distance: player.distance, wallBounced: outcome.wallBounced });
    if (outcome.jumped || outcome.doubleJumped) this.sound.playJump(outcome.doubleJumped);
    if (outcome.slid) this.sound.playSlide();
    if (outcome.wallBounced) this.sound.playWallBounce();
    if (!previouslySatisfied && practice.satisfied) {
      this.sound.playTrickChime(1, true);
      this.hooks.onToast('动作完成！继续前进到本段终点。', 'green');
    }
    // Training uses real movement but harmless scenery: no pursuit, damage, pickups or save writes.
    this.trackRenderer.updateAnimationsAndCollect(this.runElapsed, dt, player.x, 100, player.z, 0);
    this.fredAvatar.root.position.set(player.x, player.y, player.z);
    this.fredAvatar.updateGroundShadow(player.y, true);
    this.fredAvatar.syncGameplayState(player.action, player.forwardSpeed, player.roll, false, false, 0, dt, {
      wallSide: player.wallSide, wallBlend: player.wallBlend,
      wallClimbPitch: player.wallClimbPitch, vy: player.vy, wallKickTimer: player.wallKickTimer,
      lastWallKickSide: player.lastWallKickSide,
    });
    this.grimmyVisual.root.visible = false;
    this.ambientWorldFx.update(dt, player.z);
    this.parkourFx.update(dt);
    if (player.distance >= PRACTICE_LENGTH) {
      const passed = practice.finishAttempt();
      if (practice.complete) {
        this.loop.timeScale = 0;
        this.loop.setRenderFps(15);
        this.input.reset();
        this.sound.playVictory();
        this.hooks.onToast(getPracticeCompleteHint(this.input.lastInputSource), 'green');
        this.pushHud(true);
      } else {
        this.startRun('adventure', 'manor', 1, { practice });
        this.hooks.onToast(passed ? `下一项：${practice.title}` : '再试一次：本段安全重练，不消耗道具。', passed ? 'cyan' : 'gold');
      }
    }
  }

  private isStandingBlockedNextStep(player: ParkourPhysics, dt: number): boolean {
    return this.trackRenderer.isStandingBlocked(player.x, player.y, player.z) ||
      this.trackRenderer.isStandingBlocked(player.x + player.vx * dt, player.y, player.z - player.forwardSpeed * dt);
  }

  /** Uses the real floor, movement and collision pipeline, with no settlement or pursuit. */
  private fixedUpdateFailurePractice(dt: number): void {
    const session = this.failurePractice;
    const player = this.physics;
    if (!session || !player || session.complete) return;
    const segment = this.trackRenderer.getSegmentAtZ(player.z);
    const outcome = player.step(dt, this.input.consumeFrame(), {
      hasFloor: Boolean(segment && hasFloorAtPosition(segment, player.x, segment.zStart - player.z)),
      hasLeftWall: segment?.hasLeftWall ?? false, hasRightWall: segment?.hasRightWall ?? false,
      floorY: 0, standingBlocked: this.isStandingBlockedNextStep(player, dt),
    });
    if (outcome.jumped || outcome.doubleJumped) this.sound.playJump(outcome.doubleJumped);
    if (outcome.slid) this.sound.playSlide();
    if (outcome.wallBounced) this.sound.playWallBounce();
    const trapScale = player.getTrapTimeScale();
    this.trapAnimClock += dt * trapScale;
    const animation = this.trackRenderer.updateAnimationsAndCollect(this.runElapsed, dt,
      player.x, player.y, player.z, player.getMagnetRadius(), trapScale, this.trapAnimClock, player.forwardSpeed);
    // Pickups may affect this attempt's movement, but never award currency or write the save.
    for (const pickup of animation.powerupsCollected) {
      player.triggerPowerup(pickup.kind);
      if (pickup.kind === 'shockwave_bomb') this.triggerShockwaveClear(PHYSICS.SHOCKWAVE_RANGE_M);
      this.sound.playPowerup(pickup.kind);
    }
    const collision = this.trackRenderer.checkTrapCollisions(player.x, player.y, player.z,
      player.getColliderHeight(), player.action === 'SLIDE', player.furyDashTimer > 0, player.ghostCloakTimer > 0);
    if (collision.hitBoost) player.triggerBoost();
    if (collision.hitJumpPad) player.triggerJumpPad();
    if (collision.hitGliderGate) player.triggerGliderGate();
    const stumbled = collision.hitStumble && player.canStumble();
    let fatal = Boolean(collision.hitFatal) && player.invulnTimer <= 0;
    if (fatal && player.consumeShieldIfAvailable()) {
      this.trackRenderer.shatterTrap(collision.hitTrap);
      this.sound.playShieldBreak();
      fatal = false;
    }
    const hit = outcome.fellInPit || outcome.springRescued || stumbled || fatal;
    const status = session.observe(player.distance, hit);
    if (status === 'failed' || status === 'passed') {
      this.startRun(this.mode, this.world, this.stage, { failurePractice: session });
      this.hooks.onToast(status === 'passed' ? `无伤通过 ${session.streak} / 3，再巩固一次！` : '再练一次：从同一位置和机关节拍开始。', status === 'passed' ? 'green' : 'gold');
      return;
    }
    this.fredAvatar.root.position.set(player.x, player.y, player.z);
    this.fredAvatar.updateGroundShadow(player.y, player.grounded);
    this.fredAvatar.syncGameplayState(player.action, player.forwardSpeed, player.roll, false, player.boostTimer > 0, 0, dt, {
      wallSide: player.wallSide, wallBlend: player.wallBlend, wallClimbPitch: player.wallClimbPitch,
      vy: player.vy, wallKickTimer: player.wallKickTimer, lastWallKickSide: player.lastWallKickSide,
    });
    this.grimmyVisual.root.visible = false;
    this.ambientWorldFx.update(dt, player.z);
    this.parkourFx.update(dt);
    this.scanAheadHazardAndHint();
    if (status === 'complete') {
      this.loop.timeScale = 0;
      this.loop.setRenderFps(15);
      this.input.reset();
      this.sound.playVictory();
      this.hooks.onToast('连续三次无伤通过！返回完整原路线，检验刚学会的技巧。', 'green');
      this.pushHud(true);
    }
  }

  private fixedUpdate(dt: number): void {
    if (this.screen === 'DEAD') {
      this.deathSystem.update(dt);
      return;
    }
    if (this.screen !== 'PLAYING' || !this.physics || !this.grimmyChaser || !this.generator) {
      return;
    }

    this.runElapsed += dt;
    if (this.countdownTimer > 0) {
      this.input.consumeFrame();
      this.countdownTimer = Math.max(0, this.countdownTimer - dt);
      const beat =
        this.countdownTimer > 0
          ? Math.min(3, Math.ceil((this.countdownTimer / this.countdownDuration) * 3))
          : 0;
      if (beat > 0 && beat < this.countdownLastBeat) {
        this.countdownLastBeat = beat;
        this.sound.playCountdownTick(false);
        this.fredAvatar.triggerImpulse(1.06, 0.35);
        this.pushHud(true);
      } else if (this.countdownTimer === 0 && this.countdownLastBeat > 0) {
        if (this.activeDaily) {
          this.runElapsed = 0;
          this.trapAnimClock = 0;
        }
        this.countdownLastBeat = 0;
        this.sound.playCountdownTick(true);
        if (!this.practice) this.sound.playGrimmyLaugh();
        this.fredAvatar.triggerImpulse(1.18, 1.5);
        this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y, this.physics.z, 8, 'dust');
        this.fovPunch = Math.min(4.8, this.fovPunch + 2.2);
        this.pushHud(true);
      }

      if (this.introTauntTimer > 0) {
        this.introTauntTimer = Math.max(0, this.introTauntTimer - dt);
      }
      // Keep distant world visuals alive at y=100 so nothing collects or triggers early
      this.trackRenderer.updateAnimationsAndCollect(this.runElapsed, dt, 0, 100, 0, 0);
      this.parkourFx.update(dt);
      this.ambientWorldFx.update(dt, this.physics.z);
      this.fredAvatar.root.position.set(this.physics.x, this.physics.y, this.physics.z);
      this.fredAvatar.updateGroundShadow(this.physics.y, true);
      if (this.countdownTimer <= 0.22) {
        this.fredAvatar.syncGameplayState(
          'RUN',
          8.5,
          0,
          this.physics.shieldCharges > 0,
          false,
          0,
          dt
        );
      } else {
        this.fredAvatar.playClip('Idle', 0.08, 1.3);
        this.fredAvatar.syncGameplayState(
          'DEAD',
          0,
          0,
          this.physics.shieldCharges > 0,
          false,
          0,
          dt
        );
      }
      if (!this.practice) this.grimmyVisual.updateChase(
        this.physics.x,
        this.physics.y,
        this.physics.z,
        this.grimmyChaser.distance,
        false,
        dt,
        this.runElapsed,
        { introRemaining: this.introTauntTimer, hasRoof: false }
      );
      this.scanAheadHazardAndHint();
      return;
    }

    if (this.practice) {
      this.fixedUpdatePractice(dt);
      return;
    }
    if (this.failurePractice) {
      this.fixedUpdateFailurePractice(dt);
      return;
    }

    if (this.physics.grounded && this.physics.stumbleTimer <= 0 && this.physics.invulnTimer <= 0 &&
        this.failureHistory.shouldRecord(this.physics.distance)) {
      this.failureHistory.record(captureFailureCheckpoint(this.physics, this.trackRenderer.activeSegments, this.runElapsed - dt, this.trapAnimClock));
    }

    const input = this.input.consumeFrame();
    if (this.screen !== 'PLAYING') return;

    // Sample current floor & wall support under Fred
    const seg = this.trackRenderer.getSegmentAtZ(this.physics.z);
    if (seg?.setPieceTitle && !this.announcedSegments.has(seg.index)) {
      this.announcedSegments.add(seg.index);
      this.hooks.onToast(seg.setPieceTitle, 'gold');
    }
    // Smooth open-air <-> vaulted hall lighting transition + molten lava flow in Danger Caves
    const targetRoof = seg?.hasRoof ? 1.0 : 0.0;
    this.smoothRoofBlend += (targetRoof - this.smoothRoofBlend) * Math.min(1, dt * 3.5);
    const theme = getSceneryTheme(this.world, this.activeScenery);
    this.hemiLight.intensity = theme.hemiIntensity * 0.62 * (1.0 - this.smoothRoofBlend * 0.16);
    if (theme.hasLavaFloor) {
      this.textures.lavaTex.offset.y = (this.textures.lavaTex.offset.y + dt * 0.18) % 1;
    }
    const localZ = seg ? seg.zStart - this.physics.z : 0;
    const standingBlocked = this.isStandingBlockedNextStep(this.physics, dt);
    const contact = seg
      ? {
          hasFloor: hasFloorAtPosition(seg, this.physics.x, localZ),
          hasLeftWall: seg.hasLeftWall,
          hasRightWall: seg.hasRightWall,
          floorY: 0,
          standingBlocked,
        }
      : { hasFloor: true, hasLeftWall: false, hasRightWall: false, floorY: 0, standingBlocked };

    const outcome = this.physics.step(dt, input, contact);

    if (this.activeDaily && this.dailyBestAtStart && !this.dailyBestAtStart.completed &&
        !this.dailyDistancePassed && this.physics.distance > this.dailyBestAtStart.distance) {
      this.dailyDistancePassed = true;
      this.hooks.onToast('已超越今日最佳距离！继续冲向终点。', 'green');
    }

    // Trigger SFX, squash-and-stretch impulses, particle FX & toasts from physics events
    if (outcome.jumped) {
      this.sound.playJump(false);
      this.fredAvatar.triggerImpulse(1.18, 1.4);
      this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y, this.physics.z, 6, 'dust');
    }
    if (outcome.doubleJumped) {
      this.sound.playJump(true);
      this.fredAvatar.triggerImpulse(1.24, 1.8);
      this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y, this.physics.z, 8, 'cyan');
    }
    if (outcome.birdFlapped) {
      this.sound.playBirdFlap();
      this.fredAvatar.triggerImpulse(1.15, 1.25);
      this.parkourFx.emitWingFlapBurst(this.physics.x, this.physics.y, this.physics.z);
    }
    if (outcome.fastFell) {
      this.sound.playFastFall();
      this.fredAvatar.triggerImpulse(1.14, 0.8);
      this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y + 0.3, this.physics.z, 4, 'spark');
    }
    if (outcome.wallAttached) {
      this.sound.playWallScrape(this.physics.wallSide);
      this.fredAvatar.triggerImpulse(1.10, 0.6);
      this.input.rumble(55, 0.16, 0.24);
      if (this.physics.wallSide !== 0) {
        this.parkourFx.emitWallScrape(this.physics.x, this.physics.y, this.physics.z, this.physics.wallSide);
      }
      if (this.physics.wallChainCount >= 2) {
        const reward = this.styleCombo.registerTrick('wall_chain', `🧗 飞檐连蹬 ×${this.physics.wallChainCount}`);
        this.applyStyleReward(reward);
        if (this.physics.wallChainCount >= 3) {
          this.hooks.onToast(`🧗 飞檐连爬 ×${this.physics.wallChainCount}！`, 'cyan');
        }
      }
    }
    if (outcome.wallBounced) {
      this.sound.playWallBounce();
      this.fredAvatar.triggerImpulse(1.22, 1.5);
      this.input.rumble(85, 0.28, 0.45);
      if (this.physics.lastWallKickSide !== 0) {
        this.parkourFx.emitWallKickBurst(this.physics.x, this.physics.y, this.physics.z, this.physics.lastWallKickSide);
      }
    }
    if (outcome.landed) {
      if (outcome.landingImpactSpeed >= 18.0) {
        this.fredAvatar.triggerImpulse(0.70, -2.5);
        this.parkourFx.emitFastFallSlam(this.physics.x, this.physics.y, this.physics.z);
        this.sound.playLandingImpact(outcome.landingImpactSpeed);
        this.triggerShake(0.10, 0.11);
      } else {
        const sq = Math.max(0.78, 0.90 - outcome.landingImpactSpeed * 0.005);
        this.fredAvatar.triggerImpulse(sq, -1.0);
        this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y, this.physics.z, 7, 'dust');
        if (outcome.landingImpactSpeed >= 8.5) {
          this.sound.playLandingImpact(outcome.landingImpactSpeed);
        }
      }
    }
    if (outcome.slid) {
      this.sound.playSlide();
      // Keep vertical squash subtle on slide entry so low parkour stance never compresses into track carpet
      this.fredAvatar.triggerImpulse(0.95, -0.4);
      this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y, this.physics.z, 5, 'spark');
      this.slideFrictionSfxCooldown = 0.14;
    }
    if (outcome.springRescued) {
      this.sound.playSpring();
      this.fredAvatar.triggerImpulse(1.26, 2.0);
      this.fovPunch = Math.min(4.8, this.fovPunch + 2.8);
      this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y, this.physics.z, 10, 'cyan');
      this.hooks.onToast('🌀 安全弹簧弹射自救！', 'cyan');
    }

    // Continuous wall-climbing spark/dust stream, stride-synced footsteps & slide friction trail
    this.styleCombo.update(dt, this.physics.comboHeartTimer > 0);
    this.fovPunch *= Math.exp(-9.5 * dt);
    if (this.coinStreakResetTimer > 0) {
      this.coinStreakResetTimer = Math.max(0, this.coinStreakResetTimer - dt);
      if (this.coinStreakResetTimer === 0) this.coinStreakCount = 0;
    }

    const onWallNow = this.physics.action === 'WALL_RUN_L' || this.physics.action === 'WALL_RUN_R';
    if (this.physics.action === 'RUN' || onWallNow) {
      const stridePhase = this.fredAvatar.getNormalizedStridePhase();
      if (stridePhase >= 0) {
        if (this.prevStridePhase >= 0) {
          const crossedZero = stridePhase < this.prevStridePhase;
          const crossedHalf = this.prevStridePhase < 0.5 && stridePhase >= 0.5;
          if (crossedZero || crossedHalf) {
            const footSide: -1 | 1 = onWallNow
              ? (this.physics.action === 'WALL_RUN_L' ? -1 : 1)
              : crossedZero
              ? -1
              : 1;
            this.sound.playFootstep(onWallNow, this.world, footSide);
          }
        }
        this.prevStridePhase = stridePhase;
      } else {
        this.prevStridePhase = -1;
        this.footstepTimer -= dt;
        if (this.footstepTimer <= 0) {
          const cadence = Math.max(0.16, 0.30 - (this.physics.forwardSpeed - 14) * 0.007);
          this.footstepTimer = onWallNow ? cadence * 0.85 : cadence;
          this.footstepToggle = this.footstepToggle < 0 ? 1 : -1;
          const footSide: -1 | 1 = onWallNow
            ? (this.physics.action === 'WALL_RUN_L' ? -1 : 1)
            : this.footstepToggle;
          this.sound.playFootstep(onWallNow, this.world, footSide);
        }
      }
    } else {
      this.prevStridePhase = -1;
      this.footstepTimer = 0.08;
    }

    this.wallFxCooldown = Math.max(0, this.wallFxCooldown - dt);
    this.wallScrapeSfxCooldown = Math.max(0, this.wallScrapeSfxCooldown - dt);
    this.slideFrictionSfxCooldown = Math.max(0, this.slideFrictionSfxCooldown - dt);
    if (onWallNow && this.wallFxCooldown <= 0) {
      this.wallFxCooldown = 0.045;
      const wSide: -1 | 1 = this.physics.action === 'WALL_RUN_L' ? -1 : 1;
      this.parkourFx.emitWallScrape(
        this.physics.x,
        this.physics.y,
        this.physics.z,
        wSide
      );
      if (this.wallScrapeSfxCooldown <= 0) {
        this.wallScrapeSfxCooldown = 0.14;
        this.sound.playWallScrape(wSide);
      }
    } else if (this.physics.action === 'SLIDE' && this.wallFxCooldown <= 0) {
      this.wallFxCooldown = 0.065;
      this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y, this.physics.z + 0.3, 2, 'spark');
      if (this.slideFrictionSfxCooldown <= 0) {
        this.slideFrictionSfxCooldown = 0.16;
        this.sound.playSlideFriction();
      }
    }
    this.parkourFx.update(dt);
    if (outcome.shieldRecharged) {
      this.sound.playShieldRecharge();
      this.parkourFx.emitShieldBurst(this.physics.x, this.physics.y + 0.9, this.physics.z);
      this.hooks.onToast('🛡️ 圣光护盾充能就绪！', 'cyan');
      this.spawnWorldPopup(this.physics.x, this.physics.y + 2.1, this.physics.z, '🛡️ 护盾就绪!', 'cyan');
      this.pushHud(true);
    }
    if (outcome.fellInPit) {
      if (this.tryAutoReviveTotem()) {
        return;
      }
      this.lastKillerTrap = undefined;
      this.triggerDeath('FALL', false);
      return;
    }

    // Dynamic horizon stream lookahead so even extreme supersonic Endless speeds stay smoothly generated!
    const streamLookahead = Math.max(210, this.physics.forwardSpeed * 12.5);
    const lastSeg = this.trackRenderer.activeSegments[this.trackRenderer.activeSegments.length - 1];
    if (lastSeg && this.physics.z - (lastSeg.spec.zStart - lastSeg.spec.length) < streamLookahead) {
      this.spawnNextSegment();
    }
    this.trackRenderer.pruneBehind(this.physics.z);

    if (this.endlessMilestoneTimer > 0) {
      this.endlessMilestoneTimer = Math.max(0, this.endlessMilestoneTimer - dt);
      if (this.endlessMilestoneTimer === 0) {
        this.endlessMilestoneText = '';
      }
    }

    // Live Personal Best celebration & 250m survival milestones in Endless Mode
    if (
      this.mode === 'endless' &&
      this.previousBestEndlessAtStart > 0 &&
      !this.endlessNewBestCelebrated &&
      this.physics.distance > this.previousBestEndlessAtStart
    ) {
      this.endlessNewBestCelebrated = true;
      this.endlessMilestoneText = '🏆 刷新个人无尽纪录!';
      this.endlessMilestoneTimer = 3.0;
      this.hooks.onToast('🏆 刷新个人无尽纪录!', 'gold');
      this.spawnWorldPopup(this.physics.x, this.physics.y + 2.4, this.physics.z, '🏆 新纪录!', 'gold');
      this.parkourFx.emitMilestoneBurst(this.physics.x, this.physics.y + 1.0, this.physics.z);
      this.sound.playMilestoneChime();
      this.pushHud(true);
    }

    // Endless survival milestone every 250m + unified Tier escalation every 500m (never double-fire!)
    if (this.mode === 'endless' && this.physics.distance >= this.nextMilestoneDist) {
      const distHit = this.nextMilestoneDist;
      const bonus = 30;
      this.runSkullies += bonus;
      const tier = this.physics.getEndlessDifficultyTier();
      if (tier > this.endlessTierReached) {
        this.endlessTierReached = tier;
        this.endlessMilestoneText = `🔥 ${distHit}m 无尽 Lv.${tier}！全速升级 +${bonus}💀`;
        this.endlessMilestoneTimer = 2.9;
        this.hooks.onToast(`🔥 突破 ${distHit}m · 迈入无尽 Lv.${tier}！全速与机关全面升级 +${bonus}💀`, 'red');
        this.spawnWorldPopup(this.physics.x, this.physics.y + 2.2, this.physics.z, `🔥 Lv.${tier} +${bonus}💀`, 'gold');
      } else {
        this.endlessMilestoneText = `🏆 里程碑 ${distHit}m！+${bonus}💀`;
        this.endlessMilestoneTimer = 2.6;
        this.hooks.onToast(`🏆 里程碑 ${distHit}m！奖励 +${bonus} 骷髅币`, 'gold');
        this.spawnWorldPopup(this.physics.x, this.physics.y + 2.2, this.physics.z, `🏆 ${distHit}m +${bonus}💀`, 'gold');
      }
      this.parkourFx.emitMilestoneBurst(this.physics.x, this.physics.y + 0.9, this.physics.z);
      this.sound.playMilestoneChime();
      this.nextMilestoneDist += 250;
      this.pushHud(true);
    }
    if (this.mode === 'endless') {
      const tier = this.physics.getEndlessDifficultyTier();
      if (tier > this.endlessTierReached) {
        this.endlessTierReached = tier;
        this.endlessMilestoneText = `🔥 无尽强度 Lv.${tier} · ${Math.round(this.physics.forwardSpeed)} m/s！`;
        this.endlessMilestoneTimer = 2.8;
        this.sound.playMilestoneChime();
        this.parkourFx.emitMilestoneBurst(this.physics.x, this.physics.y + 1.0, this.physics.z);
        this.hooks.onToast(`🔥 迈入无尽炼狱 Lv.${tier}！速度与机关密度无上限全面狂暴！`, 'red');
        this.pushHud(true);
      }
    }

    // Animate traps (scaled smoothly by Chrono Hourglass time warp) and collect coins and pickups.
    const trapTimeScale = this.physics.getTrapTimeScale();
    this.sound.setChronoActive(this.physics.chronoTimer > 0);
    this.trapAnimClock += dt * trapTimeScale;
    const animRes = this.trackRenderer.updateAnimationsAndCollect(
      this.runElapsed,
      dt,
      this.physics.x,
      this.physics.y,
      this.physics.z,
      this.physics.getMagnetRadius(),
      trapTimeScale,
      this.trapAnimClock,
      this.physics.forwardSpeed
    );

    for (const c of animRes.coinsCollected) {
      this.runCoinsHit++;
      if (c.gold) this.goldCoinsHit++;
      else this.silverCoinsHit++;
      const orbCoinMult = this.physics.doubleCoinsTimer > 0 ? 2 : 1;
      const baseVal = (c.gold ? 5 : 1) * orbCoinMult;
      const totalVal = this.styleCombo.scaleCoinReward(baseVal);
      if (!this.activeDaily) this.runSkullies += totalVal;
      this.sound.playCoin(c.gold, this.coinStreakCount++, this.styleCombo.multiplier);
      this.coinStreakResetTimer = 0.85;
      this.parkourFx.emitCoinBurst(c.x, c.y, c.z, c.gold);
      if (c.gold || orbCoinMult > 1) {
        this.spawnWorldPopup(c.x, c.y + 0.55, c.z, this.activeDaily ? '+1 枚' : `+${totalVal}💀`, c.gold ? 'gold' : 'cyan');
      }
    }

    for (const pw of animRes.powerupsCollected) {
      this.physics.triggerPowerup(pw.kind);
      this.sound.playPowerup(pw.kind);
      this.fredAvatar.triggerImpulse(1.20);
      this.parkourFx.emitCoinBurst(pw.x, pw.y, pw.z, true);
      if (pw.kind === 'magnet') {
        this.hooks.onToast('🧲 超级磁铁球！全赛道疯狂吸币 8.5 秒！', 'cyan');
        this.spawnWorldPopup(pw.x, pw.y + 0.7, pw.z, '🧲 超级磁铁!', 'cyan');
      } else if (pw.kind === 'double_coins') {
        this.hooks.onToast(this.activeDaily ? '💰 黄金双倍球：每日收集仍按枚数统计。' : '💰 黄金双倍球！骷髅币收益 ×2 持续 10 秒！', 'gold');
        this.spawnWorldPopup(pw.x, pw.y + 0.7, pw.z, '💰 金币 ×2!', 'gold');
      } else if (pw.kind === 'shield_orb') {
        this.parkourFx.emitShieldBurst(this.physics.x, this.physics.y + 0.9, this.physics.z);
        this.hooks.onToast(`🛡️ 拾取圣光护盾球！当前护盾层数：${this.physics.shieldCharges}`, 'cyan');
        this.spawnWorldPopup(pw.x, pw.y + 0.7, pw.z, '🛡️ +1 护盾!', 'cyan');
      } else if (pw.kind === 'chrono_hourglass') {
        this.hooks.onToast('⏳ 时空沙漏启动！全场危险机关减速 56%，持续 6 秒！', 'cyan');
        this.spawnWorldPopup(pw.x, pw.y + 0.7, pw.z, '⏳ 机关缓速!', 'cyan');
      } else if (pw.kind === 'ghost_cloak') {
        this.hooks.onToast('👻 幽灵虚化斗篷！5 秒内穿透所有机关与横梁！', 'green');
        this.spawnWorldPopup(pw.x, pw.y + 0.7, pw.z, '👻 穿透幽灵!', 'green');
      } else if (pw.kind === 'sky_wings') {
        this.fovPunch = Math.min(5.0, this.fovPunch + 2.8);
        this.hooks.onToast('🪽 飞天羽翼展开！6 秒缓降 + 无限振翅连跳飞越深渊！', 'gold');
        this.spawnWorldPopup(pw.x, pw.y + 0.7, pw.z, '🪽 无限振翅!', 'gold');
      } else if (pw.kind === 'shockwave_bomb') {
        this.triggerShockwaveClear(PHYSICS.SHOCKWAVE_RANGE_M);
        this.hooks.onToast('💥 雷霆清场震荡波！震碎前方 34 米全部陷阱！', 'gold');
      } else if (pw.kind === 'fury_dash') {
        this.fovPunch = Math.min(5.2, this.fovPunch + 3.8);
        this.grimmyChaser.onBoostPad();
        this.hooks.onToast('🔥 狂暴彗星冲刺！无敌碾碎一切障碍！', 'red');
        this.spawnWorldPopup(pw.x, pw.y + 0.7, pw.z, '🔥 狂暴无敌!', 'red');
      } else {
        const meta = POWERUP_META[pw.kind];
        if (pw.kind === 'ward_bell') {
          this.grimmyChaser.onStylePushback(PHYSICS.WARD_BELL_PUSHBACK_M);
          this.grimmyVisual.triggerRecoil(0.8);
          this.parkourFx.emitShieldBurst(this.physics.x, this.physics.y + 0.9, this.physics.z);
        }
        const detail = pw.kind === 'spring_coil' ? `坠坑自救剩余 ${this.physics.springsRemaining} 次` : meta.desc;
        const accent = pw.kind === 'spring_coil' ? 'green' : pw.kind === 'ward_bell' ? 'cyan' : 'gold';
        this.hooks.onToast(`${meta.icon} ${meta.name} · ${detail}`, accent);
        this.spawnWorldPopup(pw.x, pw.y + 0.7, pw.z, `${meta.icon} ${meta.name}`, accent);
      }
      this.pushHud(true);
    }

    if (animRes.reachedFinish && this.mode === 'adventure') {
      this.triggerVictory();
      return;
    }

    // Check trap collisions + Fury-Dash smashing + Ghost Phase immunity + near-miss!
    const furyActive = this.physics.furyDashTimer > 0;
    const ghostPhase = this.physics.ghostCloakTimer > 0;
    const col = this.trackRenderer.checkTrapCollisions(
      this.physics.x,
      this.physics.y,
      this.physics.z,
      this.physics.getColliderHeight(),
      this.physics.action === 'SLIDE',
      furyActive,
      ghostPhase
    );

    for (const sm of col.furySmashed) {
      if (!this.activeDaily) this.runSkullies += 3;
      this.grimmyChaser.onStylePushback(0.4);
      this.sound.playFurySmash();
      this.triggerHitstop(0.024, 0.14);
      this.fovPunch = Math.min(5.6, this.fovPunch + 1.8);
      this.triggerShake(0.16, 0.22);
      this.parkourFx.emitExplosionBurst(sm.x, sm.y, sm.z);
      this.spawnWorldPopup(sm.x, sm.y + 1.0, sm.z, this.activeDaily ? '💥 碎障' : '💥 碎障 +3💀', 'gold');
    }

    if (col.nearestDanger) {
      this.sound.playSpatialTrapCue(col.nearestDanger.kind, col.nearestDanger.dist, col.nearestDanger.pan);
    }

    if (col.hitBoost) {
      this.physics.triggerBoost();
      this.grimmyChaser.onBoostPad();
      this.grimmyVisual.triggerRecoil(0.55);
      this.fredAvatar.triggerImpulse(1.14, 1.0);
      this.fovPunch = Math.min(4.8, this.fovPunch + 3.0);
      this.sound.playBoost();
      this.input.rumble(100, 0.25, 0.40);
      this.spawnWorldPopup(this.physics.x, this.physics.y + 2.0, this.physics.z, '⚡ 极速加速!', 'green');
    }
    if (col.hitJumpPad) {
      this.physics.triggerJumpPad();
      this.sound.playJumpPad();
      this.fredAvatar.triggerImpulse(1.28, 2.0);
      this.fovPunch = Math.min(5.0, this.fovPunch + 3.4);
      this.parkourFx.emitFloorPuff(this.physics.x, this.physics.y, this.physics.z, 12, 'cyan');
      this.input.rumble(90, 0.25, 0.45);
      const reward = this.styleCombo.registerTrick('spring_vault', '🚀 弹簧飞跃');
      this.applyStyleReward(reward);
    }
    if (col.hitGliderGate) {
      this.physics.triggerGliderGate();
      this.sound.playBoost();
      this.fovPunch = Math.min(4.5, this.fovPunch + 2.4);
      this.hooks.onToast('🪽 展开哥特滑翔翼！左右操控掠过峡谷', 'cyan');
    }
    if (col.hitStumble && this.physics.canStumble()) {
      this.runStumbles++;
      this.styleCombo.onStumble(this.physics.comboHeartTimer > 0);
      const kind = col.stumbleKind ?? 'crate';
      const knockUp = kind === 'barrel' ? 6.6 : kind === 'beartrap' ? 5.4 : 0;
      const grimmyScale = kind === 'barrel' ? 1.35 : kind === 'beartrap' ? 1.15 : kind === 'beam' ? 1.0 : 0.85;
      this.physics.triggerStumble(knockUp);
      this.grimmyChaser.onPlayerStumble(grimmyScale);
      // Preserve upright leg/foot clearance so stumble animation never squashes sneakers below floor carpet
      this.fredAvatar.triggerImpulse(0.93, -0.7);
      this.fovPunch = -2.4;
      this.triggerHitstop(kind === 'barrel' ? 0.058 : kind === 'crate' ? 0.028 : 0.044, 0.06);
      if (kind === 'barrel') {
        this.sound.playExplosion();
      } else if (kind === 'beartrap') {
        this.sound.playBeartrapSnap();
      } else if (kind === 'beam') {
        this.sound.playBeamBonk();
      } else {
        this.sound.playStumble();
      }
      this.triggerShake(kind === 'barrel' ? 0.34 : 0.24, kind === 'barrel' ? 0.38 : 0.26);
      this.input.rumble(kind === 'barrel' ? 210 : 160, 0.55, 0.78);
      const pos = col.stumblePos ?? col.crateShatteredPos ?? { x: this.physics.x, y: this.physics.y + 0.4, z: this.physics.z };
      if (kind === 'barrel') {
        this.parkourFx.emitExplosionBurst(pos.x, pos.y, pos.z);
      } else if (kind === 'crate') {
        this.parkourFx.emitCrateSplinter(pos.x, pos.y, pos.z);
      } else if (kind === 'beam' || kind === 'beartrap') {
        this.parkourFx.emitImpactSparks(pos.x, pos.y, pos.z, kind);
      }
      if (this.physics.grounded || knockUp === 0) {
        this.parkourFx.emitStumbleDust(this.physics.x, this.physics.y, this.physics.z);
      }
      const popTag =
        kind === 'beam'
          ? '💥 按 S 滑铲!'
          : kind === 'beartrap'
          ? '🪤 踩夹减速!'
          : kind === 'barrel'
          ? '💣 炸飞!'
          : '📦 绊倒!';
      this.spawnWorldPopup(this.physics.x, this.physics.y + 2.1, this.physics.z, popTag, 'red');
      if (this.grimmyChaser.distance < 4.6) {
        const urgentMsg =
          kind === 'beam'
            ? '⚠️ 低梁减速！死神逼近中，按 S / Jump 立刻脱险！'
            : kind === 'barrel'
            ? '💣 爆桶震飞！死神扑近身后，快变道拉开！'
            : '⚠️ 绊倒危机！死神就在身后！';
        this.hooks.onToast(urgentMsg, 'red');
      }
    }
    if (col.hitFatal && this.physics.invulnTimer <= 0) {
      if (this.physics.consumeShieldIfAvailable()) {
        this.trackRenderer.shatterTrap(col.hitTrap);
        this.sound.playShieldBreak();
        this.triggerHitstop(0.055, 0.05);
        this.fovPunch = 3.2;
        this.triggerShake(0.28, 0.32);
        this.parkourFx.emitShieldBurst(this.physics.x, this.physics.y + 0.9, this.physics.z);
        this.input.rumble(180, 0.60, 0.85);
        if (this.getRunSkills().shield >= 3) {
          this.runSkullies += 10;
          this.hooks.onToast('🛡️ 圣光护盾震碎机关！奖励 +10 骷髅币', 'cyan');
        } else {
          this.hooks.onToast('🛡️ 圣光护盾抵挡了一次致命撞击！', 'cyan');
        }
      } else if (this.tryAutoReviveTotem(col.hitTrap?.spec.kind)) {
        return;
      } else {
        const hitKind = col.hitTrap?.spec.kind;
        this.lastKillerTrap = hitKind;
        if (!this.save.mildMode) {
          if (hitKind === 'guillotine') this.sound.playGuillotineChop();
          else if (hitKind === 'laser_bar') this.sound.playLaserZap();
          else if (hitKind === 'spiked_roller') this.sound.playSpikedRoller();
        }
        this.triggerDeath(col.hitFatal, false);
        return;
      }
    }

    // Award post-pass Near-Miss & slide-under-beam style rewards ONLY when Fred survived cleanly!
    if (this.physics.invulnTimer <= 0) {
      for (const _nm of col.nearMisses) {
        const reward = this.styleCombo.registerTrick('near_miss');
        this.applyStyleReward(reward);
      }
      if (col.slidUnderBeam) {
        const reward = this.styleCombo.registerTrick('slide_under');
        this.applyStyleReward(reward);
      }
      if (col.vaultedOverBeam) {
        const reward = this.styleCombo.registerTrick('vault_over');
        this.applyStyleReward(reward);
      }
    }

    // Grimmy's Spectral Scythe Wave engages across ALL stages & Endless (slows under Chrono Hourglass!)
    const endlessTier = this.physics.getEndlessDifficultyTier();
    const waveEnabled = this.mode === 'endless' ? this.physics.distance >= 95 : this.physics.distance >= 65;
    const waveRes = this.reaperWave.update(
      dt,
      waveEnabled,
      this.physics.x,
      this.physics.y,
      this.physics.z,
      this.physics.forwardSpeed,
      this.grimmyChaser.distance,
      this.introTauntTimer <= 0 && seg?.floor !== 'glider_chasm' && seg?.floor !== 'gap_full' && !seg?.isFinish,
      trapTimeScale,
      endlessTier
    );
    if (waveRes.telegraphedLaneX !== null) {
      this.sound.playGrimmySlashCharge();
      this.sound.playGrimmyLaugh();
      const laneTag = waveRes.telegraphedLaneX <= -1.6 ? '左道' : waveRes.telegraphedLaneX >= 1.6 ? '右道' : '中路';
      if (this.physics.wardBellTimer > 0) {
        this.hooks.onToast(`🔔 死神锁定${laneTag}，驱魂铃生效期间可反弹镰刀波`, 'cyan');
      } else {
        this.hooks.onToast(`☠️ 死神锁死【${laneTag}】蓄力挥镰！快变道或起跳闪避！`, 'red');
      }
    }
    if (waveRes.launched) {
      this.grimmyVisual.triggerSlashArc();
    }
    if (waveRes.hitPlayer && this.physics.deflectsReaperWave()) {
      this.reaperWave.deflectWave();
      this.grimmyChaser.onStylePushback(1.8);
      this.grimmyVisual.triggerRecoil(0.75);
      this.sound.playGrimmyRecoil();
      this.parkourFx.emitShieldBurst(this.physics.x, this.physics.y + 0.9, this.physics.z);
      const label = this.physics.wardBellTimer > 0 ? '🔔 反弹镰刀波！' : '💥 击碎死神镰刀波!';
      this.spawnWorldPopup(this.physics.x, this.physics.y + 2.1, this.physics.z, label, 'cyan');
    } else if (waveRes.hitPlayer && this.physics.canStumble()) {
      if (this.physics.consumeShieldIfAvailable()) {
        this.reaperWave.deflectWave();
        this.grimmyChaser.onStylePushback(1.8);
        this.grimmyVisual.triggerRecoil(0.75);
        this.sound.playShieldBreak();
        this.sound.playGrimmyRecoil();
        this.triggerHitstop(0.055, 0.05);
        this.fovPunch = 3.0;
        this.triggerShake(0.28, 0.30);
        this.parkourFx.emitShieldBurst(this.physics.x, this.physics.y + 0.9, this.physics.z);
        this.hooks.onToast('🛡️ 圣光护盾震散并震退了死神镰刀气浪！', 'cyan');
      } else {
        this.runStumbles++;
        this.styleCombo.onStumble(this.physics.comboHeartTimer > 0);
        this.physics.triggerStumble(5.2);
        this.grimmyChaser.onPlayerStumble(1.25);
        this.fredAvatar.triggerImpulse(0.93, -0.7);
        this.triggerHitstop(0.048, 0.06);
        this.fovPunch = -2.2;
        this.sound.playBeartrapSnap();
        this.triggerShake(0.28, 0.30);
        this.parkourFx.emitImpactSparks(this.physics.x, this.physics.y + 0.8, this.physics.z, 'beartrap');
        this.hooks.onToast('💥 被死神气浪扫中绊倒！死神正在猛扑过来！', 'red');
      }
    }
    if (waveRes.dodgedPos) {
      this.grimmyChaser.onStylePushback(1.4);
      this.grimmyVisual.triggerRecoil(0.60);
      this.sound.playGrimmyRecoil();
      const reward = this.styleCombo.registerTrick('near_miss', '☠️ 戏耍死神镰刀');
      this.applyStyleReward(reward);
    }

    this.checkBountyProgress();
    this.scanAheadHazardAndHint();
    this.ambientWorldFx.update(dt, this.physics.z);

    // Update Grimmy chaser AI + adaptive danger audio + 3-stage presence choreography
    const caughtByReaper = this.grimmyChaser.update(
      dt,
      this.physics.action === 'STUMBLE',
      this.physics.boostTimer > 0,
      endlessTier
    );
    this.sound.setDangerLevel(this.grimmyChaser.warningLevel);
    if (caughtByReaper) {
      if (this.tryAutoReviveTotem()) {
        return;
      }
      this.triggerDeath('SLICED', true);
      return;
    }

    if (this.introTauntTimer > 0) {
      this.introTauntTimer = Math.max(0, this.introTauntTimer - dt);
    }
    if (
      !this.bossFlyoverTriggered &&
      this.mode === 'adventure' &&
      (this.stage === (this.world === 'trials' ? 7 : 5) || this.stage >= getWorldStageCount(this.world)) &&
      this.physics.distance >= 190
    ) {
      this.bossFlyoverTriggered = true;
      this.bossFlyoverTimer = 2.4;
      this.sound.playGrimmyLaugh();
      this.hooks.onToast('☠️ 死神 Grimmy 掠空威慑！全速突围！', 'red');
    }
    if (this.bossFlyoverTimer > 0) {
      this.bossFlyoverTimer = Math.max(0, this.bossFlyoverTimer - dt);
    }
    if (this.grimmyFlybyTimer > 0) {
      this.grimmyFlybyTimer = Math.max(0, this.grimmyFlybyTimer - dt);
    } else if (
      this.introTauntTimer <= 0 &&
      this.bossFlyoverTimer <= 0 &&
      this.reaperWave.phase === 'IDLE' &&
      this.grimmyChaser.distance >= 6.8 &&
      !seg?.isFinish
    ) {
      this.grimmyFlybyCooldown -= dt;
      if (this.grimmyFlybyCooldown <= 0) {
        this.grimmyFlybySide = this.grimmyFlybySide > 0 ? -1 : 1;
        this.grimmyFlybyTimer = 2.1;
        this.grimmyFlybyCooldown = 13.5 + Math.random() * 5.0;
        this.sound.playGrimmyLaugh();
        this.hooks.onToast('👁️ 死神 Grimmy 掠墙紧逼狂笑！小心前方陷阱！', 'red');
      }
    }
    if (this.grimmyCloseWarnCooldown > 0) {
      this.grimmyCloseWarnCooldown = Math.max(0, this.grimmyCloseWarnCooldown - dt);
    }
    if (this.grimmyChaser.distance < 3.0 && this.grimmyCloseWarnCooldown <= 0 && this.introTauntTimer <= 0) {
      this.grimmyCloseWarnCooldown = 11.0;
      this.sound.playGrimmySlashCharge();
      this.hooks.onToast('☠️ 死神镰刀近在咫尺！利用连击特技或加速板甩开他！', 'red');
    }

    // Sync Fred & Grimmy 3D meshes + dynamic ground contact drop-shadow!
    this.fredAvatar.root.position.set(this.physics.x, this.physics.y, this.physics.z);
    this.fredAvatar.updateGroundShadow(this.physics.y, contact.hasFloor);
    const showGlider =
      this.physics.gliderGateTimer > 0 ||
      this.physics.skyWingsTimer > 0 ||
      this.physics.action === 'GLIDE';
    this.fredAvatar.syncGameplayState(
      this.physics.action,
      this.physics.forwardSpeed,
      this.physics.roll,
      this.physics.shieldCharges > 0,
      showGlider,
      this.physics.invulnTimer,
      dt,
      {
        wallSide: this.physics.wallSide,
        wallBlend: this.physics.wallBlend,
        wallClimbPitch: this.physics.wallClimbPitch,
        vy: this.physics.vy,
        wallKickTimer: this.physics.wallKickTimer,
        lastWallKickSide: this.physics.lastWallKickSide,
      },
      furyActive,
      ghostPhase,
      this.physics.chronoTimer > 0,
      this.physics.stumbleDuration
    );

    const bossFlyU = this.bossFlyoverTimer > 0 ? 1.0 - this.bossFlyoverTimer / 2.4 : 0;
    const tauntFlyU = this.grimmyFlybyTimer > 0 ? 1.0 - this.grimmyFlybyTimer / 2.1 : 0;
    this.grimmyVisual.updateChase(
      this.physics.x,
      this.physics.y,
      this.physics.z,
      this.grimmyChaser.distance,
      this.grimmyChaser.slashing,
      dt,
      this.runElapsed,
      {
        introRemaining: this.introTauntTimer,
        bossFlyoverProgress: bossFlyU,
        tauntFlybyProgress: tauntFlyU,
        tauntFlybySide: this.grimmyFlybySide,
        wavePhase: this.reaperWave.phase,
        waveLaneX: this.reaperWave.laneX,
        hasRoof: Boolean(seg?.hasRoof),
      }
    );
  }

  public triggerDeath(cause: DeathCause, byReaper: boolean): void {
    if (!this.physics || this.screen === 'DEAD') return;
    if (this.failurePractice) {
      this.failurePractice.observe(this.physics.distance, true);
      this.restartRun();
      return;
    }
    const checkpoint = !byReaper ? this.failureHistory.forFailure(this.physics.distance) : null;
    this.pendingFailurePractice = checkpoint && this.physics.distance - checkpoint.player.distance <= 72
      ? new FailurePracticeSession(checkpoint, this.physics.distance) : null;
    this.physics.action = 'DEAD';
    this.screen = 'DEAD';
    this.resumeRampTimer = 0;
    this.sound.setChronoActive(false);
    this.input.reset();
    this.sound.stopBgm();
    this.sound.playDeath(cause, this.save.mildMode);
    this.triggerShake(0.38, 0.48);
    this.input.rumble(260, 0.75, 1.0);

    if (byReaper) {
      this.grimmyVisual.playClip('ScytheSlash', 0.05);
      this.grimmyVisual.root.position.set(this.physics.x, this.physics.y + 0.25, this.physics.z + 1.05);
      this.grimmyVisual.root.visible = true;
    }

    this.deathOriginVec.set(this.physics.x, this.physics.y, this.physics.z);
    const limbs = this.fredAvatar.extractLimbSnapshots();
    this.fredAvatar.setVisible(false);
    this.deathSystem.trigger(cause, this.save.mildMode, limbs, this.deathOriginVec, this.physics.forwardSpeed);

    // 75ms impact hitstop followed by 0.62s dramatic slow-motion orbit!
    this.hitstopTimer = 0.075;
    this.loop.timeScale = 0.04;
    this.slowMoRealTimer = 0.62;
    this.summaryShown = false;

    const killerTrap = byReaper ? undefined : this.lastKillerTrap;
    this.lastKillerTrap = undefined;
    const rawSummary: RunSummary = {
      mode: this.mode,
      world: this.world,
      stage: this.stage,
      victory: false,
      deathCause: cause,
      deathByReaper: byReaper,
      distance: this.activeDaily ? this.physics.distance : Math.floor(this.physics.distance),
      skulliesCollected: this.runSkullies,
      bonusSkullies: 0,
      starsEarned: 0,
      isNewBest: false,
      maxCombo: this.styleCombo.maxComboInRun,
      nearMissCount: this.styleCombo.nearMissCount,
      runStumbles: this.runStumbles,
      bountyLabel: this.getBountyLabel(),
      bountyCompleted: this.bountyDone,
      killerTrap,
      canPracticeFailure: Boolean(this.pendingFailurePractice),
      previousBestEndless: this.mode === 'endless' ? this.previousBestEndlessAtStart : undefined,
      goldCoinsHit: this.goldCoinsHit,
      silverCoinsHit: this.silverCoinsHit,
      coinsAvailable: this.mode === 'adventure' ? this.totalCoinsSpawnedInRun : undefined,
      revivedCount: this.reviveUsedInRun ? 1 : 0,
    };
    this.pendingSummary = this.settleRun(rawSummary);
    persistSaveData(this.save);
    this.hooks.onSaveChanged(this.save);
    this.hooks.onScreenChange('DEAD');
    this.pushHud(true);
  }

  private triggerVictory(): void {
    if (!this.physics) return;
    if (this.failurePractice) return;
    this.physics.action = 'VICTORY';
    this.victoryElapsed = 0;
    this.hitstopTimer = 0;
    this.resumeRampTimer = 0;
    this.sound.setChronoActive(false);
    this.loop.timeScale = 1.0;
    this.screen = 'VICTORY';
    this.input.reset();
    this.sound.stopBgm();
    this.sound.playVictory();
    this.fredAvatar.setFacingForGameplay(false);
    this.fredAvatar.triggerImpulse(1.18);
    this.grimmyVisual.root.visible = false;

    const lvl = getAdventureLevel(this.world, this.stage);
    const stars = calculateStarRating(this.runCoinsHit, this.totalCoinsSpawnedInRun, this.runStumbles);

    const bonus = (lvl?.rewardClear ?? 80) + (stars === 3 ? 50 : 0);
    const rawSummary: RunSummary = {
      mode: 'adventure',
      world: this.world,
      stage: this.stage,
      victory: true,
      deathCause: null,
      deathByReaper: false,
      distance: Math.floor(this.physics.distance),
      skulliesCollected: this.runSkullies,
      bonusSkullies: bonus,
      starsEarned: stars,
      isNewBest: false,
      maxCombo: this.styleCombo.maxComboInRun,
      nearMissCount: this.styleCombo.nearMissCount,
      runStumbles: this.runStumbles,
      bountyLabel: this.getBountyLabel(),
      bountyCompleted: this.bountyDone,
      goldCoinsHit: this.goldCoinsHit,
      silverCoinsHit: this.silverCoinsHit,
      coinsAvailable: this.totalCoinsSpawnedInRun,
      revivedCount: this.reviveUsedInRun ? 1 : 0,
    };
    const finalSummary = this.settleRun(rawSummary);
    persistSaveData(this.save);
    this.hooks.onSaveChanged(this.save);
    this.hooks.onScreenChange('VICTORY');
    this.hooks.onRunFinished(finalSummary);
    this.pushHud(true);
  }

  private triggerHitstop(durationSec: number, scale = 0.06): void {
    if (this.screen !== 'PLAYING') return;
    this.hitstopTimer = Math.max(this.hitstopTimer, durationSec);
    this.loop.timeScale = scale;
  }

  private triggerShake(duration: number, mag: number): void {
    if (!this.cameraShakeEnabled) return;
    if (this.shakeTimer <= 0) {
      this.shakeDuration = Math.max(0.01, duration);
      this.shakeMag = mag;
    } else {
      this.shakeDuration = Math.max(this.shakeDuration, duration);
      this.shakeMag = Math.max(this.shakeMag, mag);
    }
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  /** Zero-GC scan 4m..28m ahead of Fred for urgent hazard radar + contextual parkour coaching. */
  private scanAheadHazardAndHint(): void {
    if (!this.physics) {
      this.hasDangerCue = false;
      this.activeContextualHint = '';
      return;
    }
    const px = this.physics.x;
    const pz = this.physics.z;
    const lookahead = Math.min(120, Math.max(28, this.physics.forwardSpeed * 1.8));
    let bestScore = -1;
    let bestLabel = '';
    let bestLaneX = 0;
    let bestDist = 0;
    let bestUrgency = 0;
    let wallSpikeDist = 999;
    let wallSpikePan = 0;

    const coachingEligible =
      this.mode === 'adventure' &&
      ((this.stage === 1 && this.physics.distance <= 320) ||
        (this.stage === 2 && this.physics.distance <= 240) ||
        (this.world === 'trials' && this.stage <= 4 && this.physics.distance <= 360));
    let hintDist = 999;
    let bestHint = '';

    if (this.physics.skyWingsTimer > 0) {
      bestHint = '🪽 飞翼展开：狂按 W / 空格 无限振翅高飞（按 S 速降）';
      hintDist = 1;
    } else if (this.physics.ghostCloakTimer > 0) {
      bestHint = '👻 幽灵虚化：可穿行前方陷阱（仍需留意悬崖深渊）';
      hintDist = 1;
    } else if (
      coachingEligible &&
      (this.physics.action === 'GLIDE' || this.physics.gliderGateTimer > 0) &&
      (this.world === 'stakes' || this.world === 'trials')
    ) {
      bestHint = '🪽 左右转向掠过峡谷，按 S 可快速降落';
      hintDist = 1;
    }

    const onWall = this.physics.action === 'WALL_RUN_L' || this.physics.action === 'WALL_RUN_R';
    const segs = this.trackRenderer.activeSegments;
    for (let si = 0; si < segs.length; si++) {
      const seg = segs[si];
      const segStart = seg.spec.zStart;
      const segEnd = segStart - seg.spec.length;
      if (segEnd > pz + 2 || segStart < pz - lookahead - 4) continue;

      if (coachingEligible && hintDist > 4) {
        const segAhead = pz - segStart;
        const isWallChasm =
          (seg.spec.floor === 'gap_full' || seg.spec.floor === 'gap_left' || seg.spec.floor === 'gap_right') &&
          (seg.spec.hasLeftWall || seg.spec.hasRightWall);
        if (isWallChasm && segAhead >= -18 && segAhead <= 24) {
          const d = Math.max(3, segAhead);
          if (d < hintDist) {
            hintDist = d;
            bestHint = '🧗 跳向侧面墙体触发飞檐走壁';
          }
        }
      }

      const traps = seg.traps;
      for (let ti = 0; ti < traps.length; ti++) {
        const t = traps[ti];
        if (t.shattered) continue;
        const kind = t.spec.kind;
        const aheadZ = pz - t.liveZ;

        if (coachingEligible && aheadZ >= 3 && aheadZ <= 26 && aheadZ < hintDist) {
          if (kind === 'glider_gate' && !t.spec.triggered) {
            hintDist = aheadZ;
            bestHint = '🪽 穿过风门后按跳滑翔';
          } else if (kind === 'guillotine') {
            hintDist = aheadZ;
            bestHint = '⚔️ 盯紧铡刀抬起瞬间冲刺通过';
          } else if (kind === 'low_beam' && !t.spec.triggered) {
            hintDist = aheadZ;
            bestHint = '⬇ 按 S / 下划 滑铲穿过低梁';
          } else if (kind === 'wall_spike' && this.world === 'trials' && this.stage <= 4) {
            hintDist = aheadZ;
            bestHint = '🧱 飞檐走壁时看准墙刺空档蹬壁换边';
          } else if (kind === 'laser_bar' && this.world === 'trials' && this.stage <= 4) {
            hintDist = aheadZ;
            bestHint = '⚡ 跳跃越过旋转激光或从外道绕行';
          } else if (kind === 'spiked_roller' && this.world === 'trials' && this.stage <= 4) {
            hintDist = aheadZ;
            bestHint = '⚙️ 观察滚筒扫动方向，反方向闪避或起跳';
          } else if (kind === 'jump_pad' && !t.spec.triggered && this.stage === 1 && this.physics.distance <= 240) {
            hintDist = aheadZ;
            bestHint = '🚀 踩上弹簧跳板凌空飞跃障碍';
          }
        }

        // Keep an immediate threat visible until it has actually passed the player.
        if (aheadZ < -1.4 || aheadZ > lookahead) continue;
        const label = HAZARD_RADAR_LABELS[kind];
        if (!label) continue;
        if (kind === 'low_beam' && t.spec.triggered) continue;
        if (kind === 'flame_vent' && !t.activeHazard && aheadZ > 16) continue;

        const isFullTrackThreat =
          kind === 'low_beam' ||
          kind === 'sawblade' ||
          kind === 'spiked_roller' ||
          kind === 'crossbow';
        const cueLaneX = kind === 'low_beam' ? 0 : t.liveX;
        const lateralGap = Math.abs(t.liveX - px);

        if (kind === 'wall_spike') {
          const wallRelevant = onWall || seg.spec.floor === 'gap_full' || lateralGap < 3.2;
          if (!wallRelevant) continue;
          if (aheadZ <= 16 && aheadZ < wallSpikeDist) {
            wallSpikeDist = aheadZ;
            wallSpikePan = Math.max(-1, Math.min(1, (t.liveX - px) / TRACK_HALF_WIDTH));
          }
        }

        const inPath =
          kind === 'low_beam' ||
          (isFullTrackThreat ? lateralGap < 3.3 : kind === 'laser_bar' ? lateralGap < 2.6 : lateralGap < 2.2);
        const distNorm = Math.max(0, Math.min(1, 1 - aheadZ / lookahead));
        const score =
          distNorm +
          (inPath ? 0.45 : 0) +
          (kind === 'guillotine' || kind === 'rolling_boulder' || kind === 'laser_bar' || kind === 'spiked_roller'
            ? 0.08
            : 0);
        if (score > bestScore) {
          bestScore = score;
          bestLabel = label;
          bestLaneX = cueLaneX;
          bestDist = Number(aheadZ.toFixed(1));
          bestUrgency = Math.max(
            0.15,
            Math.min(1, inPath ? 0.35 + distNorm * 0.65 : 0.15 + distNorm * 0.55)
          );
        }
      }
    }

    if (wallSpikeDist <= 16 && this.countdownTimer <= 0) {
      this.sound.playSpatialTrapCue('wall_spike', wallSpikeDist, wallSpikePan);
    }

    if (bestScore >= 0) {
      this.tmpDangerCue.label = bestLabel;
      this.tmpDangerCue.laneX = bestLaneX;
      this.tmpDangerCue.dist = bestDist;
      this.tmpDangerCue.urgency = bestUrgency;
      this.hasDangerCue = true;
    } else {
      this.hasDangerCue = false;
    }
    this.activeContextualHint = bestHint;
  }

  private renderFrame(realDt: number): void {
    let shakeAmp = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - realDt);
      const t = this.shakeTimer / Math.max(0.01, this.shakeDuration);
      shakeAmp = this.cameraShakeEnabled ? this.shakeMag * t * t : 0;
      if (this.shakeTimer === 0) {
        this.shakeMag = 0;
      }
    }

    if (this.screen !== 'PAUSED' && this.nightSkyGroup.visible) {
      const cloudTime = this.screen === 'MENU' || this.screen === 'SHOP' || this.screen === 'LEVELS'
        ? this.showcaseElapsed
        : this.runElapsed;
      for (let i = 0; i < this.skyClouds.length; i++) {
        const c = this.skyClouds[i];
        let nx = c.mesh.position.x + c.speed * realDt;
        if (nx > c.rangeX) nx = -c.rangeX;
        c.mesh.position.x = nx;
        c.mesh.position.y = c.baseY + Math.sin(cloudTime * 0.25 + c.phase) * 0.45;
      }
      if (this.skyHaloOuterMesh && this.skyHaloOuterMesh.visible) {
        const hPulse = 1.0 + Math.sin(cloudTime * 0.7) * 0.03;
        this.skyHaloOuterMesh.scale.set(hPulse, hPulse, 1);
      }
    }

    if (this.screen === 'MENU' || this.screen === 'SHOP' || this.screen === 'LEVELS') {
      this.showcaseElapsed += realDt;
      this.fredAvatar.updateMenuShowcase(realDt, this.showcaseElapsed);
      if (this.screen === 'MENU') {
        this.grimmyVisual.updateMenuShowcase(realDt, this.showcaseElapsed);
      }
      this.ambientWorldFx.update(realDt, 0);

      // The shop uses an off-centre projection to frame Fred in the free space around its drawer.
      const isShop = this.screen === 'SHOP';
      this.camera.position.set(isShop ? 0.25 : -1.15, 1.55 + Math.sin(this.showcaseElapsed * 0.8) * 0.08, 4.35);
      this.camera.lookAt(isShop ? 0 : -0.95, isShop ? 0.86 : 1.05, 0);
      this.nightSkyGroup.position.set(0, 0, 0);

      // Subtle warm/cool 3-point theatrical lighting + tightened showcase shadow frustum
      this.setDirShadowExtent(9.5);
      const flicker = Math.sin(this.showcaseElapsed * 7.5) * 0.65 + Math.sin(this.showcaseElapsed * 17.0) * 0.35;
      if (isShop) {
        this.dirLight.position.set(-2.8, 7.0, 6.2);
        this.dirLight.target.position.set(0.0, 0.9, 0.0);
        this.fillLight.position.set(2.4, 2.0, 2.2);
        this.fillLight.intensity = 3.4 + flicker * 0.35;
        this.showcaseRimLight.position.set(0.5, 3.2, -2.8);
        this.showcaseRimLight.intensity = 16.0;
        this.showcaseWarmRimLight.position.set(-2.3, 1.9, -2.8);
      } else {
        this.dirLight.position.set(3.8, 7.2, 6.2);
        this.dirLight.target.position.set(-0.45, 0.9, -0.35);
        this.fillLight.position.set(-2.8, 2.0, 2.0);
        this.fillLight.intensity = 3.6 + flicker * 0.4;
        this.showcaseRimLight.position.set(-0.4, 3.2, -2.8);
        this.showcaseRimLight.intensity = 16.5;
        this.showcaseWarmRimLight.position.set(2.3, 1.9, -2.8);
      }
      this.dirLight.target.updateMatrixWorld();
      this.showcaseWarmRimLight.intensity = 12.5 + flicker * 1.4;

      for (let i = 0; i < this.showcaseTorches.length; i++) {
        const flick = 1.15 + Math.sin(this.showcaseElapsed * 11 + i * 2.1) * 0.04;
        this.showcaseTorches[i].scale.set(1.16, flick, 1.16);
      }
      for (let i = 0; i < this.showcaseBraziers.length; i++) {
        const b = this.showcaseBraziers[i];
        const f1 = Math.sin(this.showcaseElapsed * 9.5 + b.phase);
        const f2 = Math.cos(this.showcaseElapsed * 15.2 + b.phase * 1.7);
        const sy = 0.96 + f1 * 0.14 + f2 * 0.07;
        const sxz = 1.0 - f1 * 0.06;
        b.outer.scale.set(sxz, sy, sxz);
        b.outer.rotation.z = f2 * 0.06;
        b.inner.scale.set(sxz, 0.98 + f2 * 0.16, sxz);
      }
      for (let i = 0; i < this.showcaseBanners.length; i++) {
        const bn = this.showcaseBanners[i];
        bn.mesh.rotation.x = 0.045 + Math.sin(this.showcaseElapsed * 2.15 + bn.phase) * 0.042;
        bn.mesh.rotation.z = Math.cos(this.showcaseElapsed * 1.45 + bn.phase) * 0.018;
      }
    } else if (this.physics) {
      this.setDirShadowExtent(28);
      if (this.screen === 'DEAD') {
        // Handle impact hitstop -> slow-mo ramp back to normal and orbit camera around ragdoll!
        if (this.hitstopTimer > 0) {
          this.hitstopTimer = Math.max(0, this.hitstopTimer - realDt);
          if (this.hitstopTimer <= 0) {
            this.loop.timeScale = 0.25;
          }
        } else if (this.slowMoRealTimer > 0) {
          this.slowMoRealTimer -= realDt;
          if (this.slowMoRealTimer <= 0) {
            this.loop.timeScale = 1.0;
          }
        }
        if (!this.summaryShown && this.deathSystem.elapsed > 0.48 && this.pendingSummary) {
          this.summaryShown = true;
          this.hooks.onRunFinished(this.pendingSummary);
        }
        const isSlash = Boolean(this.grimmyChaser?.slashing) && this.deathSystem.elapsed < 0.75;
        this.grimmyVisual.updateChase(
          this.physics.x,
          this.physics.y,
          this.physics.z,
          Math.max(1.1, this.grimmyChaser?.distance ?? 2.2),
          isSlash,
          realDt * this.loop.timeScale,
          this.runElapsed,
          !isSlash
        );

        const orbitAngle = Math.min(1.15, this.deathSystem.elapsed * 0.9);
        const radius = this.deathSystem.cause === 'FALL' ? 8.2 : 4.0;
        const height = this.deathSystem.cause === 'FALL' ? 6.2 : 2.05;
        const fp = this.deathSystem.focusPos;
        const sx = shakeAmp > 0 ? (Math.random() - 0.5) * shakeAmp : 0;
        const sy = shakeAmp > 0 ? (Math.random() - 0.5) * shakeAmp : 0;
        this.camera.position.set(
          fp.x + Math.sin(orbitAngle) * radius + sx,
          Math.max(0.85, fp.y + height) + sy,
          fp.z + Math.cos(orbitAngle) * radius
        );
        this.camera.lookAt(fp.x, Math.max(-2, fp.y + 0.35), fp.z);
      } else if (this.screen === 'VICTORY') {
        // Heroic front victory camera orbiting celebrating Fred in front of the glowing portal!
        this.victoryElapsed += realDt;
        this.fredAvatar.syncGameplayState('VICTORY', 0, 0, false, false, 0, realDt);
        this.fredAvatar.modelPivot.rotation.y = Math.sin(this.victoryElapsed * 1.1) * 0.28;
        const orbit = Math.sin(this.victoryElapsed * 0.55) * 0.55;
        const fx = this.physics.x;
        const fy = Math.max(0, this.physics.y);
        const fz = this.physics.z;
        const nextFov = this.camera.fov + (50 - this.camera.fov) * Math.min(1, realDt * 6);
        if (Math.abs(nextFov - this.camera.fov) > 0.005) {
          this.camera.fov = nextFov;
          this.camera.updateProjectionMatrix();
        }
        this.camera.position.set(fx + Math.sin(orbit) * 4.4, fy + 2.05, fz + Math.cos(orbit) * 4.4);
        this.camera.lookAt(fx, fy + 1.15, fz - 0.5);
        this.dirLight.position.set(fx + 5, fy + 10, fz + 8);
        this.dirLight.target.position.set(fx, fy + 1.0, fz);
        this.fillLight.position.set(fx - 2.2, fy + 2.6, fz + 3.2);
        this.fillLight.intensity = 4.0;
      } else {
        if (this.screen === 'PLAYING' && this.hitstopTimer > 0) {
          this.hitstopTimer = Math.max(0, this.hitstopTimer - realDt);
          if (this.hitstopTimer <= 0) {
            this.loop.timeScale = 1.0;
          }
        } else if (this.screen === 'PLAYING' && this.resumeRampTimer > 0) {
          this.resumeRampTimer = Math.max(0, this.resumeRampTimer - realDt);
          const progress = 1.0 - this.resumeRampTimer / 0.48;
          this.loop.timeScale = 0.28 + 0.72 * Math.min(1, progress);
          if (this.resumeRampTimer === 0) {
            this.loop.timeScale = 1.0;
          }
        }

        // Silky critically-damped parkour chase camera with track-locked aerial visibility!
        const wb = this.physics.wallBlend;
        const speedFovBoost = Math.min(5.5, Math.max(0, this.physics.forwardSpeed - 12.4) * 0.40);
        const isSliding = this.physics.action === 'SLIDE';
        const motionScale = this.cameraShakeEnabled ? 1.0 : 0.45;
        const stateFov =
          this.physics.furyDashTimer > 0
            ? 64 + 9 * motionScale
            : this.physics.boostTimer > 0
            ? 64 + 7 * motionScale
            : this.physics.gliderGateTimer > 0 || this.physics.skyWingsTimer > 0
            ? 64 + 5 * motionScale
            : 64 + wb * 4.2 * motionScale - (isSliding ? 2.0 * motionScale : 0);
        const targetFov = Math.max(
          60,
          Math.min(88, stateFov + speedFovBoost * motionScale + this.fovPunch * motionScale)
        );
        const nextFov = this.camera.fov + (targetFov - this.camera.fov) * (1 - Math.exp(-7.5 * realDt));
        if (Math.abs(nextFov - this.camera.fov) > 0.004) {
          this.camera.fov = nextFov;
          this.camera.updateProjectionMatrix();
        }

        const aerialPullback = Math.min(1.55, Math.max(0, this.physics.y - 0.55) * 0.34);
        const desiredZOffset =
          (this.physics.gliderGateTimer > 0 || this.physics.skyWingsTimer > 0
            ? 8.9
            : this.physics.furyDashTimer > 0
            ? 8.2
            : this.physics.boostTimer > 0
            ? 7.85
            : (isSliding ? 6.0 : 6.4) + wb * 0.65 + Math.min(0.6, Math.max(0, this.physics.forwardSpeed - 14) * 0.045)) +
          aerialPullback;

        const targetSlideDip = isSliding ? -0.44 : 0;
        this.camSlideDip += (targetSlideDip - this.camSlideDip) * (1 - Math.exp(-13.0 * realDt));

        // Dampen vertical tracking so landing track & chasm edges stay comfortably in frame at jump apex!
        const desiredX = this.physics.x * (0.60 - wb * 0.14);
        const desiredY = Math.max(1.25, 3.5 + this.physics.y * 0.64 + wb * 0.35 + this.camSlideDip);
        const desiredLookX = this.physics.x * (0.44 + wb * 0.18);
        const desiredLookY = 1.48 + this.physics.y * 0.44 + wb * 0.28 + this.camSlideDip * 0.65;
        const stumbleWobble =
          this.physics.action === 'STUMBLE' && this.cameraShakeEnabled
            ? Math.sin((this.physics.stumbleDuration - this.physics.stumbleTimer) * 18) * 0.055
            : 0;
        const desiredCamRoll = (this.cameraShakeEnabled ? this.physics.roll * 0.17 : 0) + stumbleWobble;

        if (!this.camInitialized) {
          this.camSmoothX = desiredX;
          this.camSmoothY = desiredY;
          this.camSmoothZOffset = desiredZOffset;
          this.camSmoothLookX = desiredLookX;
          this.camSmoothLookY = desiredLookY;
          this.camSmoothRoll = desiredCamRoll;
          this.camInitialized = true;
        } else {
          const ax = 1 - Math.exp(-9.5 * realDt);
          const ay = 1 - Math.exp(-8.5 * realDt);
          const az = 1 - Math.exp(-7.2 * realDt);
          const al = 1 - Math.exp(-11.0 * realDt);
          const ar = 1 - Math.exp(-8.0 * realDt);
          this.camSmoothX += (desiredX - this.camSmoothX) * ax;
          this.camSmoothY += (desiredY - this.camSmoothY) * ay;
          this.camSmoothZOffset += (desiredZOffset - this.camSmoothZOffset) * az;
          this.camSmoothLookX += (desiredLookX - this.camSmoothLookX) * al;
          this.camSmoothLookY += (desiredLookY - this.camSmoothLookY) * al;
          this.camSmoothRoll += (desiredCamRoll - this.camSmoothRoll) * ar;
        }

        let sx = 0;
        let sy = 0;
        if (shakeAmp > 0) {
          sx = (Math.random() - 0.5) * shakeAmp;
          sy = (Math.random() - 0.5) * shakeAmp;
        }

        this.camera.position.set(this.camSmoothX + sx, this.camSmoothY + sy, this.physics.z + this.camSmoothZOffset);
        this.camera.lookAt(this.camSmoothLookX, this.camSmoothLookY, this.physics.z - 12.0);
        this.camera.rotateZ(this.camSmoothRoll + sx * 0.03);

        // Texel-snapped directional shadow tracking (zero shadow-swimming along deck & pillars!)
        const shadowHalfExtent = 28;
        const shadowMapRes = this.dirLight.shadow.mapSize.x || 2048;
        const texelSize = (shadowHalfExtent * 2) / shadowMapRes;
        this.tmpShadowTarget.set(this.physics.x, 0, this.physics.z - 16);
        const snapU = Math.round(this.tmpShadowTarget.dot(this.dirLightRight) / texelSize) * texelSize;
        const snapV = Math.round(this.tmpShadowTarget.dot(this.dirLightUp) / texelSize) * texelSize;
        const snapW = this.tmpShadowTarget.dot(this.dirLightFwd);
        this.dirLight.target.position
          .set(0, 0, 0)
          .addScaledVector(this.dirLightRight, snapU)
          .addScaledVector(this.dirLightUp, snapV)
          .addScaledVector(this.dirLightFwd, snapW);
        this.dirLight.target.updateMatrixWorld();
        this.dirLight.position.copy(this.dirLight.target.position).add(this.dirLightOffset);

        this.fillLight.position.set(this.physics.x, this.physics.y + 4.2, this.physics.z - 5);
        this.fillLight.intensity = 3.4;
        if (this.nightSkyGroup.visible) {
          this.nightSkyGroup.position.set(0, 0, this.physics.z);
        }
      }
    }

    this.renderer.render(this.scene, this.camera);

    const now = performance.now();
    if (now - this.lastHudPush > 80) {
      this.pushHud(false);
    }
  }

  private pushHud(force: boolean): void {
    if (!force && this.screen !== 'PLAYING') return;
    this.lastHudPush = performance.now();
    this.hooks.onHudUpdate(this.getSnapshot());
  }

  public getSnapshot(): HudSnapshot {
    const isWallRun = this.physics?.action === 'WALL_RUN_L' || this.physics?.action === 'WALL_RUN_R';
    const maxWallT =
      (this.physics?.wallChainCount ?? 0) >= 2
        ? PHYSICS.WALL_RUN_MAX_TIME * 0.78
        : PHYSICS.WALL_RUN_MAX_TIME;
    const wallStaminaRatio = isWallRun
      ? Math.max(0, Math.min(1, (this.physics?.wallRunTimer ?? 0) / maxWallT))
      : 0;
    const bag = this.activeDaily || this.practice || this.failurePractice ? { revive_totem: 0, chrono_charm: 0, rocket_start: 0 } : this.save.consumables ?? DEFAULT_CONSUMABLES;
    const source = this.input.lastInputSource;
    const dailyPace = this.activeDaily && !this.practice && (this.screen === 'PLAYING' || this.screen === 'PAUSED')
      ? getDailyPace(this.dailyBestAtStart, {
        completed: false, distance: this.physics?.distance ?? 0, coins: this.runCoinsHit,
        stumbles: this.runStumbles, maxCombo: this.styleCombo.maxComboInRun,
      }, this.targetDistance)
      : undefined;
    return {
      dailyDate: this.activeDaily?.dateKey,
      dailyPace,
      inputSource: source,
      inputHint: getInputHint(source),
      practice: Boolean(this.practice || this.failurePractice),
      failurePractice: Boolean(this.failurePractice),
      practiceHint: this.failurePractice ? this.failurePractice.complete ? '练习完成！返回完整原路线，从头挑战。' : '按原速度练习刚才的机关。连续三次无伤通过，不计成绩、不消耗随身道具。' : this.practice ? this.practice.complete ? getPracticeCompleteHint(source) : this.practice.satisfied ? '动作完成！继续前进到本段终点。' : getPracticeHint(this.practice.lessonIndex, source) : undefined,
      practiceProgress: this.failurePractice ? `${this.failurePractice.streak} / 3 · 连续无伤通过` : this.practice?.progress,
      practiceComplete: this.failurePractice?.complete ?? this.practice?.complete,
      screen: this.screen,
      mode: this.mode,
      world: this.world,
      stage: this.stage,
      levelName: this.levelName,
      distance: this.failurePractice?.complete
        ? Math.ceil(this.targetDistance - this.failurePractice.checkpoint.player.distance)
        : Math.max(0, Math.floor((this.physics?.distance ?? 0) - (this.failurePractice?.checkpoint.player.distance ?? 0))),
      targetDistance: this.failurePractice ? Math.ceil(this.targetDistance - this.failurePractice.checkpoint.player.distance) : this.targetDistance,
      speed: Math.round(this.physics?.forwardSpeed ?? 0),
      speedCap: undefined,
      runSkullies: this.activeDaily ? this.runCoinsHit : this.runSkullies,
      runCoinsHit: this.runCoinsHit,
      totalCoinsSpawnedInRun: this.totalCoinsSpawnedInRun,
      runStumbles: this.runStumbles,
      totalSkullies: this.save.skullies,
      shieldCharges: this.physics?.shieldCharges ?? 0,
      springsRemaining: this.physics?.springsRemaining ?? 0,
      grimmyDistance: Number((this.grimmyChaser?.distance ?? 7.5).toFixed(1)),
      grimmyWarning: this.grimmyChaser?.warningLevel ?? 0,
      gliding:
        (this.physics?.gliderGateTimer ?? 0) > 0 ||
        (this.physics?.skyWingsTimer ?? 0) > 0 ||
        this.physics?.action === 'GLIDE',
      boosting: (this.physics?.boostTimer ?? 0) > 0,
      furyDash: (this.physics?.furyDashTimer ?? 0) > 0,
      magnetOrbSec: Number((this.physics?.magnetBoostTimer ?? 0).toFixed(1)),
      doubleCoinsSec: Number((this.physics?.doubleCoinsTimer ?? 0).toFixed(1)),
      furyDashSec: Number((this.physics?.furyDashTimer ?? 0).toFixed(1)),
      chronoOrbSec: Number((this.physics?.chronoTimer ?? 0).toFixed(1)),
      ghostCloakSec: Number((this.physics?.ghostCloakTimer ?? 0).toFixed(1)),
      skyWingsSec: Number((this.physics?.skyWingsTimer ?? 0).toFixed(1)),
      comboHeartSec: Number((this.physics?.comboHeartTimer ?? 0).toFixed(1)),
      wardBellSec: Number((this.physics?.wardBellTimer ?? 0).toFixed(1)),
      gripBootsSec: Number((this.physics?.gripBootsTimer ?? 0).toFixed(1)),
      endlessTier: this.physics?.getEndlessDifficultyTier() ?? 1,
      reviveTotems: bag.revive_totem,
      chronoCharms: bag.chrono_charm,
      rocketStarts: bag.rocket_start,
      reviveUsedInRun: this.reviveUsedInRun,
      mildMode: this.save.mildMode,
      muted: this.save.muted,
      graphicsQuality: this.save.graphicsQuality ?? 'high',
      fps: this.loop.fps,
      showFps: Boolean(this.save.preferences?.showFps),
      action: this.physics?.action ?? 'IDLE',
      wallStaminaRatio,
      wallChainCount: this.physics?.wallChainCount ?? 0,
      wallMaxChains: PHYSICS.WALL_MAX_CHAINS_PER_AIR,
      comboCount: this.styleCombo.comboCount,
      comboMultiplier: this.styleCombo.multiplier,
      comboFreshness: this.styleCombo.getFreshnessRatio(),
      lastTrickLabel: this.styleCombo.lastTrickTimer > 0 ? this.styleCombo.lastTrickLabel : '',
      bountyLabel: this.getBountyLabel(),
      bountyDone: this.bountyDone,
      countdownSec: this.countdownTimer > 0 ? Number(this.countdownTimer.toFixed(2)) : 0,
      contextualHint: this.activeContextualHint,
      hazardCue: this.hasDangerCue ? this.tmpDangerCue : null,
      endlessMilestone: this.endlessMilestoneTimer > 0 ? this.endlessMilestoneText : '',
      shieldRechargeProgress: this.physics ? this.physics.getShieldRechargeProgress() : 0,
      grimmyWavePhase: this.reaperWave.phase,
      grimmyWaveLaneX: this.reaperWave.laneX,
      grimmyRecoiling: (this.grimmyChaser?.recoilTimer ?? 0) > 0.05,
    };
  }

  public getLoadedModelKeys(): ModelKey[] {
    return this.models.getLoadedGlbKeys();
  }

  public previewWallClimb(side: 'left' | 'right' = 'left'): void {
    if (!this.physics) return;
    const sign: -1 | 1 = side === 'left' ? -1 : 1;
    this.physics.x = sign * (PLAYER_MAX_X - 0.15);
    this.physics.y = 2.45;
    this.physics.vy = 4.5;
    this.physics.vx = 0;
    this.physics.grounded = false;
    this.physics.action = side === 'left' ? 'WALL_RUN_L' : 'WALL_RUN_R';
    this.physics.wallSide = sign;
    this.physics.wallBlend = 1.0;
    this.physics.wallClimbPitch = 0.24;
    this.physics.wallRunTimer = 1.1;
    this.physics.roll = sign * 0.44;
    this.camInitialized = false;
    for (let i = 0; i < 6; i++) {
      this.parkourFx.emitWallScrape(this.physics.x, this.physics.y - i * 0.10, this.physics.z + i * 0.35, sign);
    }
  }

  public previewWallKick(): void {
    if (!this.physics) return;
    const side: -1 | 1 = this.physics.wallSide !== 0 ? this.physics.wallSide : -1;
    const pushDir = side < 0 ? 1 : -1;
    this.physics.vx = pushDir * PHYSICS.WALL_BOUNCE_VX;
    this.physics.vy = PHYSICS.WALL_BOUNCE_VY;
    this.physics.action = 'JUMP';
    this.physics.wallSide = 0;
    this.physics.wallRunTimer = 0;
    this.physics.lastWallKickSide = side;
    this.physics.wallKickTimer = 0.34;
    this.parkourFx.emitWallKickBurst(this.physics.x, this.physics.y, this.physics.z, side);
  }

  public previewComboNearMiss(): void {
    if (!this.physics) return;
    this.introTauntTimer = 0;
    for (let i = 0; i < 5; i++) {
      const r = this.styleCombo.registerTrick('near_miss');
      this.applyStyleReward(r);
    }
    this.pushHud(true);
  }

  public previewGrimmyFlank(): void {
    if (!this.physics || !this.grimmyChaser) return;
    this.introTauntTimer = 0;
    this.grimmyChaser.distance = 2.85;
    this.grimmyChaser.warningLevel = 0.65;
    this.pushHud(true);
  }

  public previewTrapShowcase(): void {
    if (!this.physics) return;
    this.introTauntTimer = 0;
    this.trackRenderer.clear();
    const z0 = this.physics.z - 2;
    this.trackRenderer.mountSegment({
      index: 99,
      world: 'caves',
      zStart: z0,
      length: 30,
      floor: 'solid',
      hasLeftWall: true,
      hasRightWall: true,
      hasRoof: true,
      traps: [
        { id: 'sh-1', kind: 'spikes', x: TRACK_LANES[0], y: 0, zOffset: 8, phase: 1.5 },
        { id: 'sh-2', kind: 'jump_pad', x: TRACK_LANES[1], y: 0, zOffset: 8, phase: 0 },
        { id: 'sh-3', kind: 'stumble_crate', x: TRACK_LANES[2], y: 0, zOffset: 8, phase: 0 },
        { id: 'sh-4', kind: 'low_beam', x: 0, y: 1.05, zOffset: 13.5, phase: 0 },
        { id: 'sh-5', kind: 'rolling_boulder', x: TRACK_LANES[0], y: 0, zOffset: 19, phase: 0 },
        { id: 'sh-6', kind: 'falling_ceiling', x: TRACK_LANES[1], y: 4.1, zOffset: 19, phase: 0 },
        { id: 'sh-7', kind: 'stalactite', x: TRACK_LANES[2], y: 3.6, zOffset: 19, phase: 0 },
        { id: 'sh-8', kind: 'crossbow', x: -TRACK_HALF_WIDTH, y: 0, zOffset: 16, phase: 0.4 },
      ],
      coins: [],
    });
    this.physics.x = 0;
    this.physics.y = 0;
    this.physics.forwardSpeed = 0;
  }

  private exposeDebugHandle(): void {
    (window as unknown as Record<string, unknown>).__FRED_DEBUG__ = {
      getLoadedModelKeys: () => this.getLoadedModelKeys(),
      getSnapshot: () => this.getSnapshot(),
      getScenery: () => ({ id: this.activeScenery, world: this.world }),
      selectScenery: (world: WorldId, id: SceneryId) => this.selectScenery(world, id),
      startMode: (mode: GameMode, world: WorldId, stage = 1) => this.startRun(mode, world, stage),
      startPractice: () => this.startPractice(),
      startFailurePractice: () => this.startFailurePractice(),
      returnToFullRun: () => this.returnToFullRun(),
      startDaily: () => this.startDailyChallenge(),
      restartRun: () => this.restartRun(),
      startNewRoute: () => this.startNewRoute(),
      getRouteSeed: () => this.activeDaily?.seed ?? this.runRoute.seed,
      setMildMode: (v: boolean) => this.setMildMode(v),
      triggerTestDeath: (cause: DeathCause) => this.triggerDeath(cause, false),
      triggerTestVictory: () => this.triggerVictory(),
      setSkin: (skin: SkinId) => this.previewSkin(skin),
      previewWallClimb: (side: 'left' | 'right' = 'left') => this.previewWallClimb(side),
      previewWallKick: () => this.previewWallKick(),
      previewComboNearMiss: () => this.previewComboNearMiss(),
      previewGrimmyFlank: () => this.previewGrimmyFlank(),
      previewTrapShowcase: () => this.previewTrapShowcase(),
    };
  }

  private handleShowcasePointerDown = (e: PointerEvent): void => {
    if (this.screen !== 'SHOP' && this.screen !== 'MENU') return;
    this.showcaseDragging = true;
    this.showcaseLastPointerX = e.clientX;
  };

  private handleShowcasePointerMove = (e: PointerEvent): void => {
    if (!this.showcaseDragging) return;
    if (this.screen !== 'SHOP' && this.screen !== 'MENU') {
      this.showcaseDragging = false;
      return;
    }
    const dx = e.clientX - this.showcaseLastPointerX;
    this.showcaseLastPointerX = e.clientX;
    this.fredAvatar.nudgeShowcaseYaw(dx * 0.012);
  };

  private handleShowcasePointerUp = (): void => {
    this.showcaseDragging = false;
  };

  private handleShowcaseDblClick = (): void => {
    if (this.screen === 'SHOP' || this.screen === 'MENU') {
      this.fredAvatar.resetShowcaseYaw();
    }
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.input.reset();
      this.sound.setPageHidden(true);
      if (this.screen === 'PLAYING' && !this.practice?.complete && !this.failurePractice?.complete) {
        this.togglePause();
      }
      this.loop.stop();
    } else {
      if (this.initialized) this.loop.start();
      this.sound.setPageHidden(false);
    }
  };

  private frameShopPreview(): void {
    const { innerWidth: width, innerHeight: height } = window;
    const drawer = this.screen === 'SHOP' && document.querySelector<HTMLElement>('.shop-drawer');
    if (drawer) {
      // Layout offsets ignore the drawer's entrance animation. Stack the stage above the list on phones.
      if (drawer.offsetTop > height * 0.15) {
        this.camera.fov = 29;
        this.camera.setViewOffset(width, drawer.offsetTop, 0, 0, width, height);
      } else {
        this.camera.fov = 37;
        this.camera.setViewOffset(width, height, (width - drawer.offsetLeft) / 2, 0, width, height);
      }
    } else {
      if (this.screen === 'MENU' || this.screen === 'LEVELS') this.camera.fov = 46;
      this.camera.aspect = width / height;
      this.camera.clearViewOffset();
    }
  }

  private handleResize = (): void => {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.frameShopPreview();
  };

  dispose(): void {
    this.loop.stop();
    this.sound.dispose();
    this.input.detach(window);
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.canvas.removeEventListener('pointerdown', this.handleShowcasePointerDown);
    window.removeEventListener('pointermove', this.handleShowcasePointerMove);
    window.removeEventListener('pointerup', this.handleShowcasePointerUp);
    window.removeEventListener('pointercancel', this.handleShowcasePointerUp);
    this.canvas.removeEventListener('dblclick', this.handleShowcaseDblClick);
    this.deathSystem.dispose();
    this.parkourFx.dispose();
    this.reaperWave.dispose();
    this.ambientWorldFx.dispose();
    this.trackRenderer.dispose();
    disposeProceduralTextures(this.textures);
    this.fredAvatar?.dispose();
    this.grimmyVisual?.dispose();
    for (const geo of this.ownedGeos) {
      geo.dispose();
    }
    this.ownedGeos.length = 0;
    for (const mat of this.ownedMats) {
      mat.dispose();
    }
    this.ownedMats.length = 0;
    for (const tex of this.ownedTexs) {
      tex.dispose();
    }
    this.ownedTexs.length = 0;
    for (const tex of Object.values(this.skyTexCache)) {
      tex?.dispose();
    }
    this.models.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
  }
}
