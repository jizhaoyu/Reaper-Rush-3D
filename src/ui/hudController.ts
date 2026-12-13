import { DEATH_CAUSE_LABEL, pickDeathQuote } from './deathQuotes';
import { calculateStarRating, getCoinCollectionRatio } from '../core/starRating';
import type { HudSnapshot, AppScreenState } from '../game/RunningFredGame';
import type { ConsumableId, RunSummary, TouchControlsMode } from '../core/types';

export interface HudDangerCueView {
  label: string;
  laneX: number;
  dist: number;
  urgency: number;
}

export type HudRenderSnapshot = HudSnapshot & {
  countdownSec?: number;
  contextualHint?: string;
  hazardCue?: HudDangerCueView | null;
  endlessMilestone?: string;
  shieldRechargeProgress?: number;
  endlessTier?: number;
  chronoOrbSec?: number;
  ghostCloakSec?: number;
  skyWingsSec?: number;
  reviveTotems?: number;
  chronoCharms?: number;
  rocketStarts?: number;
  reviveUsedInRun?: boolean;
  grimmyWavePhase?: 'IDLE' | 'TELEGRAPH' | 'ACTIVE';
  grimmyWaveLaneX?: number;
  grimmyRecoiling?: boolean;
  practice?: boolean;
  practiceHint?: string;
  practiceProgress?: string;
  practiceComplete?: boolean;
};

export type PocketConsumableAction = Extract<ConsumableId, 'chrono_charm' | 'rocket_start'>;

export type VirtualAction = 'left' | 'right' | 'jump' | 'slide';

const POWERUP_BADGES = [
  { timer: 'furyDashSec', id: 'fury', tone: 'red', label: '🔥 狂暴' },
  { timer: 'chronoOrbSec', id: 'chrono', tone: 'purple', label: '⏳ 缓时' },
  { timer: 'ghostCloakSec', id: 'ghost', tone: 'mint', label: '👻 穿透' },
  { timer: 'skyWingsSec', id: 'wings', tone: 'sky', label: '🪽 飞翼' },
  { timer: 'doubleCoinsSec', id: 'double', tone: 'gold', label: '💰 ×2' },
  { timer: 'magnetOrbSec', id: 'magnet', tone: 'cyan', label: '🧲' },
  { timer: 'comboHeartSec', id: 'heart', tone: 'purple', label: '💗 保连' },
  { timer: 'wardBellSec', id: 'bell', tone: 'cyan', label: '🔔 驱魂' },
  { timer: 'gripBootsSec', id: 'boots', tone: 'red', label: '🥾 防绊' },
] as const;

export class HudController {
  private readonly root: HTMLElement;
  private readonly vignette: HTMLElement;
  private readonly toastHost: HTMLElement;
  private readonly distEl: HTMLElement;
  private readonly progressBarWrap: HTMLElement;
  private readonly progressFill: HTMLElement;
  private readonly progressPctEl: HTMLElement;
  private readonly dailyPaceEl: HTMLElement;
  private readonly dailyPaceLabelEl: HTMLElement;
  private readonly dailyPaceDetailEl: HTMLElement;
  private readonly dailyBestMarkerEl: HTMLElement;
  private readonly levelLabel: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly coinsEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly shieldPill: HTMLElement;
  private readonly springPill: HTMLElement;
  private readonly shieldChargeWrap: HTMLElement;
  private readonly shieldChargeText: HTMLElement;
  private readonly shieldChargeFill: HTMLElement;
  private readonly mildChip: HTMLElement;
  private readonly muteChip: HTMLElement;
  private readonly pauseChip: HTMLElement;
  private readonly reaperMeter: HTMLElement;
  private readonly reaperBarFill: HTMLElement;
  private readonly reaperText: HTMLElement;
  private readonly controlsHint: HTMLElement;
  private readonly actionChip: HTMLElement;
  private readonly speedLines: HTMLElement;
  private readonly hazardRadar: HTMLElement;
  private readonly radarDirEl: HTMLElement;
  private readonly radarLabelEl: HTMLElement;
  private readonly radarDistEl: HTMLElement;
  private readonly radarFill: HTMLElement;
  private readonly milestoneBanner: HTMLElement;
  private readonly comboCard: HTMLElement;
  private readonly comboMultEl: HTMLElement;
  private readonly comboSubEl: HTMLElement;
  private readonly comboBarFill: HTMLElement;
  private readonly trickCallout: HTMLElement;
  private readonly countdownOverlay: HTMLElement;
  private readonly countdownNumEl: HTMLElement;
  private readonly countdownSubEl: HTMLElement;
  private readonly contextHintEl: HTMLElement;
  private readonly virtualControlsEl: HTMLElement;
  private readonly wallGaugeWrap: HTMLElement;
  private readonly wallGaugeFill: HTMLElement;
  private readonly wallGaugeText: HTMLElement;
  private readonly bountyChip: HTMLElement;
  private readonly starRatingChip: HTMLElement;
  private readonly starRatingProgress: HTMLElement;
  private readonly powerupStrip: HTMLElement;
  private readonly powerupBadges: {
    config: typeof POWERUP_BADGES[number]; element: HTMLSpanElement; seconds: number;
  }[];
  private readonly pocketStrip: HTMLElement;
  private readonly pocketChronoBtn: HTMLButtonElement;
  private readonly pocketRocketBtn: HTMLButtonElement;
  private readonly pocketChronoCnt: HTMLElement;
  private readonly pocketRocketCnt: HTMLElement;
  private readonly pocketTotemEl: HTMLElement;
  private readonly floatingHost: HTMLElement;
  private readonly practiceCard: HTMLElement;
  private readonly practiceProgressEl: HTMLElement;
  private readonly practiceHintEl: HTMLElement;
  private readonly practiceDoneBtn: HTMLButtonElement;

  // Virtual touch controls state
  private touchControlsMode: TouchControlsMode = 'auto';
  private lastScreen: AppScreenState = 'MENU';
  private prevVirtualVisible = false;
  private readonly virtualButtons = new Map<VirtualAction, HTMLButtonElement>();
  private readonly virtualPointers = new Map<VirtualAction, Set<number>>();

  // Diff cache to avoid redundant DOM writes & layout/style invalidations
  private prevVisible = false;
  private prevLevelName = '';
  private prevDistText = '';
  private prevSpeedText = '';
  private prevCoinsText = '';
  private prevFpsText = '';
  private prevProgressVisible = false;
  private prevProgressScale = '';
  private prevProgressPct = '';
  private prevActionText = '';
  private prevActionTone = '';
  private prevShield = -1;
  private prevSpring = -1;
  private prevShowFps: boolean | null = null;
  private prevAuraTone = '';
  private prevShieldChargeVisible = false;
  private prevShieldChargeText = '';
  private prevShieldChargeScale = '';
  private prevMild: boolean | null = null;
  private prevMuted: boolean | null = null;
  private prevDangerScale = '';
  private prevReaperText = '';
  private prevReaperLevel: 'safe' | 'danger' | 'critical' = 'safe';
  private prevReaperLevelInit = false;
  private prevReaperTelegraph: boolean | null = null;
  private prevReaperRecoil: boolean | null = null;
  private prevVignetteOpacity = '';
  private prevRadarVisible = false;
  private prevRadarDir = '';
  private prevRadarLabel = '';
  private prevRadarDist = '';
  private prevRadarScale = '';
  private prevRadarUrgency = '';
  private prevMilestoneVisible = false;
  private prevMilestoneText = '';
  private prevContextHintVisible = false;
  private prevContextHintText = '';
  private countdownPeak = 0;
  private wasCountingDown = false;
  private goBannerUntil = 0;
  private prevCountdownVisible = false;
  private prevCountdownNum = '';
  private prevCountdownSub = '';
  private prevCountdownGo: boolean | null = null;
  private prevComboVisible = false;
  private prevComboHot: boolean | null = null;
  private prevComboMult = '';
  private prevComboSub = '';
  private prevComboScale = '';
  private prevTrickText = '';
  private prevWallVisible = false;
  private prevWallScale = '';
  private prevWallLow: boolean | null = null;
  private prevWallText = '';
  private prevBountyText = '';
  private prevBountyDone: boolean | null = null;
  private prevPowerupStripVisible = false;
  private prevPocketVisible = false;
  private prevChronoCnt = -1;
  private prevRocketCnt = -1;
  private prevTotemCnt = -1;
  private prevTotemUsed: boolean | null = null;
  private prevSpeedOpacity = '';
  private prevControlsFaded: boolean | null = null;
  private prevPractice = false;
  private prevPracticeCardVisible = false;
  private prevPracticeProgress = '';
  private prevPracticeHint = '';
  private prevPracticeComplete: boolean | null = null;
  private prevStarRatingVisible = false;
  private prevStarRatingText = '';
  private prevInputHint = '';
  private prevDaily = false;
  private prevDailyPaceVisible = false;
  private prevDailyPaceLabel = '';
  private prevDailyPaceDetail = '';
  private prevDailyPaceState = '';
  private prevDailyMarkerVisible = false;
  private prevDailyMarkerLeft = '';

  constructor(
    container: HTMLElement,
    private readonly actions: {
      onPause: () => void;
      onReturnToRun?: () => void;
      onToggleMild: () => void;
      onToggleMute: () => void;
      onVirtualInput?: (action: VirtualAction, active: boolean) => void;
      onUsePocketItem?: (id: PocketConsumableAction) => void;
    }
  ) {
    this.root = document.createElement('div');
    this.root.id = 'hud-layer';
    this.root.className = 'hud-layer hidden';
    this.root.innerHTML = `
      <div class="reaper-vignette" id="reaper-vignette"></div>
      <div class="aura-edge" id="aura-edge"></div>
      <div class="speed-lines" id="speed-lines"></div>
      <div class="floating-host" id="floating-host"></div>

      <div class="hud-countdown hidden" id="hud-countdown" aria-live="polite">
        <div class="countdown-num" id="countdown-num">3</div>
        <div class="countdown-sub" id="countdown-sub">准备狂奔 · A/D 换道 · W 跳 · S 滑铲</div>
      </div>

      <div class="hud-top">
        <div class="hud-card hud-left">
          <div class="hud-stage-row">
            <div class="hud-stage" id="hud-stage">惊悚古堡 · 1关</div>
            <span class="hud-progress-pct hidden" id="hud-progress-pct">0%</span>
          </div>
          <div class="hud-metrics">
            <span class="hud-dist" id="hud-dist">0 m</span>
            <span class="hud-sep">|</span>
            <span class="hud-speed" id="hud-speed">16 m/s</span>
            <span class="hud-action-badge" id="hud-action" data-tone="run">狂奔</span>
          </div>
          <div class="hud-progress-wrap" id="hud-progress-wrap">
            <div class="hud-progress-fill" id="hud-progress-fill"></div>
            <span class="hud-daily-best-marker hidden" id="hud-daily-best-marker" title="今日最佳距离位置" aria-hidden="true"></span>
          </div>
          <div class="hud-daily-pace hidden" id="hud-daily-pace">
            <strong class="daily-pace-label"></strong>
            <span class="daily-pace-detail"></span>
          </div>
          <div class="wall-gauge-wrap hidden" id="wall-gauge-wrap">
            <span class="wall-gauge-text" id="wall-gauge-text">🧗 抓墙体力 1/2</span>
            <div class="wall-gauge-track">
              <div class="wall-gauge-fill" id="wall-gauge-fill"></div>
            </div>
          </div>
          <div class="bounty-chip" id="hud-bounty">🎯 特技 0/3</div>
          <div class="bounty-chip hud-star-rating hidden" id="hud-star-rating" aria-label="本关收集率与冲星目标">
            <span id="hud-star-rating-progress"></span><br />
            <small>35% +1★ · 62%或零绊倒再 +1★</small>
          </div>
        </div>

        <div class="hud-center-stack">
          <div class="hazard-radar hidden" id="hazard-radar" data-urgency="warn">
            <div class="radar-head">
              <span class="radar-dir" id="radar-dir">▲ 正前</span>
              <span class="radar-label" id="radar-label">前方机关</span>
              <span class="radar-dist" id="radar-dist">14m</span>
            </div>
            <div class="radar-bar-track">
              <div class="radar-bar-fill" id="radar-fill"></div>
            </div>
          </div>

          <div class="endless-milestone hidden" id="endless-milestone"></div>

          <div class="combo-card hidden" id="combo-card">
            <div class="combo-head">
              <span class="combo-mult" id="combo-mult">×1.2</span>
              <span class="combo-sub" id="combo-sub">1 连击</span>
            </div>
            <div class="combo-bar-track">
              <div class="combo-bar-fill" id="combo-bar-fill"></div>
            </div>
            <div class="trick-callout hidden" id="trick-callout">⚡ 极限擦肩 +4💀</div>
          </div>
        </div>

        <div class="hud-card hud-right">
          <div class="hud-right-head">
            <div class="hud-coins">
              <span class="skully-icon">💀</span>
              <span id="hud-coins">0</span>
            </div>
            <span class="hud-fps" id="hud-fps">60 FPS</span>
          </div>
          <div class="hud-pills">
            <span class="pill pill-cyan" id="hud-shield" title="圣光护盾可用次数">🛡️ 0</span>
            <span class="pill pill-gold" id="hud-spring" title="安全弹簧自救次数">🌀 0</span>
            <button type="button" class="chip-btn" id="hud-mild-btn" title="切换温和/暗黑 (G)" aria-label="切换温和或暗黑模式">💀 暗黑</button>
            <button type="button" class="chip-btn" id="hud-mute-btn" title="静音切换 (M)" aria-label="切换静音">🔊</button>
            <button type="button" class="chip-btn" id="hud-pause-btn" title="暂停游戏 (P / Esc)" aria-label="暂停游戏">⏸</button>
          </div>
          <div class="shield-charge-wrap hidden" id="shield-charge-wrap">
            <span class="shield-charge-text" id="shield-charge-text">🛡️ 护盾充能 0%</span>
            <div class="shield-charge-track">
              <div class="shield-charge-fill" id="shield-charge-fill"></div>
            </div>
          </div>
          <div class="powerup-strip hidden" id="powerup-strip" aria-label="生效中的道具"></div>
          <div class="pocket-strip hidden" id="pocket-strip" aria-label="破关随身道具">
            <button type="button" class="pocket-btn" id="pocket-chrono" title="快捷键 1 或 Q：随身时空沙漏（全场机关减速6秒）">⏳ [Q] <b id="pocket-chrono-cnt">×0</b></button>
            <button type="button" class="pocket-btn" id="pocket-rocket" title="快捷键 2 或 E：破障爆破手雷（震碎前方34m机关+暴走冲锋）">🚀 [E] <b id="pocket-rocket-cnt">×0</b></button>
            <span class="pocket-totem" id="pocket-totem" title="遭遇致命机关/深渊坠落时自动显灵复活一次">💖 <b id="pocket-totem-cnt">×0</b></span>
          </div>
        </div>
      </div>

      <div class="hud-context-hint hidden" id="hud-context-hint"></div>

      <div class="hud-practice hidden" id="hud-practice" aria-label="操作训练指导">
        <div class="practice-progress" id="practice-progress">操作训练</div>
        <p class="practice-hint" id="practice-hint" aria-live="polite"></p>
        <button type="button" class="btn-primary hidden" id="btn-practice-done">返回主菜单 (Esc)</button>
        <span class="practice-note">自由练习 · 不消耗道具 · R 重练</span>
      </div>

      <div class="hud-bottom">
        <div class="controls-hint" id="controls-hint">
          <span><b>A/D / ←→</b> 连续转向</span>
          <span><b>W/Space</b> 跳 · 二段跳</span>
          <span><b>S/Shift</b> 滑铲 · 速降</span>
          <span><b>贴墙 / 跳板</b> 飞檐凌跃</span>
        </div>
        <div class="reaper-meter" id="reaper-meter">
          <span class="reaper-label" id="reaper-label">☠️ 死神 Grimmy 距离 7.5 m</span>
          <div class="reaper-track">
            <div class="reaper-fill" id="reaper-fill"></div>
          </div>
        </div>
      </div>

      <div class="virtual-controls hidden" id="virtual-controls" aria-label="虚拟触控按键">
        <div class="vpad-cluster vpad-left">
          <button type="button" class="vpad-btn vpad-steer" data-vaction="left" aria-label="向左转向">
            <span class="vpad-glyph">◀</span>
            <span class="vpad-cap">左移</span>
          </button>
          <button type="button" class="vpad-btn vpad-steer" data-vaction="right" aria-label="向右转向">
            <span class="vpad-glyph">▶</span>
            <span class="vpad-cap">右移</span>
          </button>
        </div>
        <div class="vpad-cluster vpad-right">
          <button type="button" class="vpad-btn vpad-action vpad-jump" data-vaction="jump" aria-label="跳跃或二段跳">
            <span class="vpad-glyph">⬆</span>
            <span class="vpad-cap">跳跃</span>
          </button>
          <button type="button" class="vpad-btn vpad-action vpad-slide" data-vaction="slide" aria-label="滑铲或速降">
            <span class="vpad-glyph">⬇</span>
            <span class="vpad-cap">滑铲</span>
          </button>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.toastHost = document.createElement('div');
    this.toastHost.id = 'toast-host';
    this.toastHost.className = 'toast-host';
    container.appendChild(this.toastHost);

    this.vignette = this.root.querySelector('#reaper-vignette')!;
    this.distEl = this.root.querySelector('#hud-dist')!;
    this.progressBarWrap = this.root.querySelector('#hud-progress-wrap')!;
    this.progressFill = this.root.querySelector('#hud-progress-fill')!;
    this.progressPctEl = this.root.querySelector('#hud-progress-pct')!;
    this.dailyPaceEl = this.root.querySelector('#hud-daily-pace')!;
    this.dailyPaceLabelEl = this.dailyPaceEl.querySelector('.daily-pace-label')!;
    this.dailyPaceDetailEl = this.dailyPaceEl.querySelector('.daily-pace-detail')!;
    this.dailyBestMarkerEl = this.root.querySelector('#hud-daily-best-marker')!;
    this.levelLabel = this.root.querySelector('#hud-stage')!;
    this.speedEl = this.root.querySelector('#hud-speed')!;
    this.coinsEl = this.root.querySelector('#hud-coins')!;
    this.fpsEl = this.root.querySelector('#hud-fps')!;
    this.shieldPill = this.root.querySelector('#hud-shield')!;
    this.springPill = this.root.querySelector('#hud-spring')!;
    this.shieldChargeWrap = this.root.querySelector('#shield-charge-wrap')!;
    this.shieldChargeText = this.root.querySelector('#shield-charge-text')!;
    this.shieldChargeFill = this.root.querySelector('#shield-charge-fill')!;
    this.mildChip = this.root.querySelector('#hud-mild-btn') as HTMLButtonElement;
    this.muteChip = this.root.querySelector('#hud-mute-btn') as HTMLButtonElement;
    this.pauseChip = this.root.querySelector('#hud-pause-btn') as HTMLButtonElement;
    this.reaperMeter = this.root.querySelector('#reaper-meter')!;
    this.reaperBarFill = this.root.querySelector('#reaper-fill')!;
    this.reaperText = this.root.querySelector('#reaper-label')!;
    this.controlsHint = this.root.querySelector('#controls-hint')!;
    this.actionChip = this.root.querySelector('#hud-action')!;
    this.speedLines = this.root.querySelector('#speed-lines')!;
    this.hazardRadar = this.root.querySelector('#hazard-radar')!;
    this.radarDirEl = this.root.querySelector('#radar-dir')!;
    this.radarLabelEl = this.root.querySelector('#radar-label')!;
    this.radarDistEl = this.root.querySelector('#radar-dist')!;
    this.radarFill = this.root.querySelector('#radar-fill')!;
    this.milestoneBanner = this.root.querySelector('#endless-milestone')!;
    this.comboCard = this.root.querySelector('#combo-card')!;
    this.comboMultEl = this.root.querySelector('#combo-mult')!;
    this.comboSubEl = this.root.querySelector('#combo-sub')!;
    this.comboBarFill = this.root.querySelector('#combo-bar-fill')!;
    this.trickCallout = this.root.querySelector('#trick-callout')!;
    this.countdownOverlay = this.root.querySelector('#hud-countdown')!;
    this.countdownNumEl = this.root.querySelector('#countdown-num')!;
    this.countdownSubEl = this.root.querySelector('#countdown-sub')!;
    this.contextHintEl = this.root.querySelector('#hud-context-hint')!;
    this.practiceCard = this.root.querySelector('#hud-practice')!;
    this.practiceProgressEl = this.root.querySelector('#practice-progress')!;
    this.practiceHintEl = this.root.querySelector('#practice-hint')!;
    this.practiceDoneBtn = this.root.querySelector('#btn-practice-done')!;
    this.practiceDoneBtn.addEventListener('click', () => {
      if (this.practiceDoneBtn.dataset.failurePractice === 'true') this.actions.onReturnToRun?.();
      else this.actions.onPause();
    });
    this.virtualControlsEl = this.root.querySelector('#virtual-controls')!;
    this.wallGaugeWrap = this.root.querySelector('#wall-gauge-wrap')!;
    this.wallGaugeFill = this.root.querySelector('#wall-gauge-fill')!;
    this.wallGaugeText = this.root.querySelector('#wall-gauge-text')!;
    this.bountyChip = this.root.querySelector('#hud-bounty')!;
    this.starRatingChip = this.root.querySelector('#hud-star-rating')!;
    this.starRatingProgress = this.root.querySelector('#hud-star-rating-progress')!;
    this.powerupStrip = this.root.querySelector('#powerup-strip')!;
    this.powerupBadges = POWERUP_BADGES.map(config => {
      const element = document.createElement('span');
      element.id = `orb-${config.id}`;
      element.className = `orb-badge orb-${config.tone} hidden`;
      this.powerupStrip.appendChild(element);
      return { config, element, seconds: 0 };
    });
    this.pocketStrip = this.root.querySelector('#pocket-strip')!;
    this.pocketChronoBtn = this.root.querySelector('#pocket-chrono') as HTMLButtonElement;
    this.pocketRocketBtn = this.root.querySelector('#pocket-rocket') as HTMLButtonElement;
    this.pocketChronoCnt = this.root.querySelector('#pocket-chrono-cnt')!;
    this.pocketRocketCnt = this.root.querySelector('#pocket-rocket-cnt')!;
    this.pocketTotemEl = this.root.querySelector('#pocket-totem')!;
    this.floatingHost = this.root.querySelector('#floating-host')!;

    this.pocketChronoBtn.addEventListener('click', () => {
      this.pocketChronoBtn.blur();
      this.actions.onUsePocketItem?.('chrono_charm');
    });
    this.pocketRocketBtn.addEventListener('click', () => {
      this.pocketRocketBtn.blur();
      this.actions.onUsePocketItem?.('rocket_start');
    });

    this.mildChip.addEventListener('click', () => {
      this.mildChip.blur();
      this.actions.onToggleMild();
    });
    this.muteChip.addEventListener('click', () => {
      this.muteChip.blur();
      this.actions.onToggleMute();
    });
    this.pauseChip.addEventListener('click', () => {
      this.pauseChip.blur();
      this.actions.onPause();
    });

    this.bindVirtualControls();
    window.addEventListener('resize', this.handleWindowResize);
    window.addEventListener('blur', this.releaseAllVirtualInputs);
  }

  private bindVirtualControls(): void {
    const buttons = this.virtualControlsEl.querySelectorAll<HTMLButtonElement>('[data-vaction]');
    buttons.forEach((btn) => {
      const action = btn.dataset.vaction as VirtualAction;
      const pointers = new Set<number>();
      this.virtualButtons.set(action, btn);
      this.virtualPointers.set(action, pointers);

      const activatePointer = (pointerId: number) => {
        const wasEmpty = pointers.size === 0;
        pointers.add(pointerId);
        if (wasEmpty) {
          btn.classList.add('active');
          this.actions.onVirtualInput?.(action, true);
        }
      };

      const releasePointer = (pointerId: number) => {
        if (!pointers.delete(pointerId)) return;
        if (pointers.size === 0) {
          btn.classList.remove('active');
          this.actions.onVirtualInput?.(action, false);
        }
      };

      btn.addEventListener('pointerdown', (ev) => {
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        ev.preventDefault();
        ev.stopPropagation();
        try {
          btn.setPointerCapture(ev.pointerId);
        } catch {
          // Synthetic pointer events without active OS pointer may throw NotFoundError
        }
        activatePointer(ev.pointerId);
      });

      btn.addEventListener('pointerup', (ev) => {
        ev.preventDefault();
        releasePointer(ev.pointerId);
      });
      btn.addEventListener('pointercancel', (ev) => {
        releasePointer(ev.pointerId);
      });
      btn.addEventListener('pointerleave', (ev) => {
        const captured = typeof btn.hasPointerCapture === 'function' && btn.hasPointerCapture(ev.pointerId);
        if (!captured) {
          releasePointer(ev.pointerId);
        }
      });
      btn.addEventListener('lostpointercapture', (ev) => {
        releasePointer(ev.pointerId);
      });
      btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
    });
  }

  private releaseAllVirtualInputs = (): void => {
    for (const [action, pointers] of this.virtualPointers.entries()) {
      if (pointers.size > 0) {
        pointers.clear();
        this.virtualButtons.get(action)?.classList.remove('active');
        this.actions.onVirtualInput?.(action, false);
      }
    }
  };

  private handleWindowResize = (): void => {
    this.syncVirtualControlsVisibility();
  };

  private shouldShowVirtualControls(): boolean {
    if (!this.prevVisible || this.lastScreen !== 'PLAYING') return false;
    if (this.touchControlsMode === 'on') return true;
    if (this.touchControlsMode === 'off') return false;
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 820;
    const isCoarse =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const hasTouch = typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
    return isNarrow || isCoarse || hasTouch;
  }

  private syncVirtualControlsVisibility(): void {
    const show = this.shouldShowVirtualControls();
    if (show === this.prevVirtualVisible) return;
    this.prevVirtualVisible = show;
    this.virtualControlsEl.classList.toggle('hidden', !show);
    this.root.classList.toggle('touch-controls-active', show);
    if (!show) {
      this.releaseAllVirtualInputs();
    }
  }

  setTouchControlsMode(mode: TouchControlsMode): void {
    if (this.touchControlsMode === mode) {
      this.syncVirtualControlsVisibility();
      return;
    }
    this.touchControlsMode = mode;
    this.syncVirtualControlsVisibility();
  }

  setVisible(visible: boolean): void {
    if (this.prevVisible === visible) return;
    this.prevVisible = visible;
    this.root.classList.toggle('hidden', !visible);
    if (!visible) {
      this.countdownPeak = 0;
      this.wasCountingDown = false;
      this.goBannerUntil = 0;
      this.releaseAllVirtualInputs();
    }
    this.syncVirtualControlsVisibility();
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleWindowResize);
    window.removeEventListener('blur', this.releaseAllVirtualInputs);
    this.releaseAllVirtualInputs();
  }

  update(snap: HudRenderSnapshot): void {
    const isPractice = Boolean(snap.practice);
    const isDaily = Boolean(snap.dailyDate);
    if (isDaily !== this.prevDaily) {
      this.prevDaily = isDaily;
      this.root.classList.toggle('daily-mode', isDaily);
    }
    if (snap.inputHint && snap.inputHint !== this.prevInputHint) {
      this.prevInputHint = snap.inputHint;
      this.controlsHint.textContent = snap.inputHint;
    }
    if (isPractice !== this.prevPractice) {
      this.prevPractice = isPractice;
      this.root.classList.toggle('practice-mode', isPractice);
    }
    const showPractice = isPractice && (snap.countdownSec ?? 0) <= 0;
    if (showPractice !== this.prevPracticeCardVisible) {
      this.prevPracticeCardVisible = showPractice;
      this.practiceCard.classList.toggle('hidden', !showPractice);
    }
    if (isPractice) {
      const complete = Boolean(snap.practiceComplete);
      this.practiceDoneBtn.dataset.failurePractice = String(Boolean(snap.failurePractice));
      this.practiceDoneBtn.textContent = snap.failurePractice ? '返回完整原路线' : '训练完成 · 返回菜单';
      this.practiceDoneBtn.classList.toggle('hidden', !complete && !snap.failurePractice);
      const progress = complete ? snap.failurePractice ? '✓ 连续三次无伤通过' : '✓ 操作训练完成' : snap.practiceProgress || '操作训练';
      const hint = snap.practiceHint || snap.inputHint || '按 A / D 转向，空格跳跃，S 滑铲。';
      if (progress !== this.prevPracticeProgress) {
        this.prevPracticeProgress = progress;
        this.practiceProgressEl.textContent = progress;
      }
      if (hint !== this.prevPracticeHint) {
        this.prevPracticeHint = hint;
        this.practiceHintEl.textContent = hint;
      }
      if (complete !== this.prevPracticeComplete) {
        this.prevPracticeComplete = complete;
        this.practiceCard.classList.toggle('complete', complete);
        this.practiceDoneBtn.classList.toggle('hidden', !complete && !snap.failurePractice);
        if (complete) requestAnimationFrame(() => this.practiceDoneBtn.focus());
      }
    }
    if (snap.screen !== this.lastScreen) {
      this.lastScreen = snap.screen;
      this.syncVirtualControlsVisibility();
    }

    if (snap.levelName !== this.prevLevelName) {
      this.prevLevelName = snap.levelName;
      this.levelLabel.textContent = snap.levelName;
    }

    const isAdventureProgress = (snap.mode === 'adventure' || isDaily) && snap.targetDistance > 0;
    const distText = isAdventureProgress
      ? `${snap.distance} / ${snap.targetDistance} m`
      : `${snap.distance} m`;
    if (distText !== this.prevDistText) {
      this.prevDistText = distText;
      this.distEl.textContent = distText;
    }

    const speedText =
      snap.mode === 'endless'
        ? `${snap.speed} m/s · 🔥Lv.${snap.endlessTier ?? 1} ∞`
        : `${snap.speed} m/s`;
    if (speedText !== this.prevSpeedText) {
      this.prevSpeedText = speedText;
      this.speedEl.textContent = speedText;
    }

    const coinsText = `${snap.runSkullies}`;
    if (coinsText !== this.prevCoinsText) {
      this.prevCoinsText = coinsText;
      this.coinsEl.textContent = coinsText;
    }

    const showStarRating = snap.mode === 'adventure' && !isPractice && !isDaily && (snap.totalCoinsSpawnedInRun ?? 0) > 0;
    if (showStarRating !== this.prevStarRatingVisible) {
      this.prevStarRatingVisible = showStarRating;
      this.starRatingChip.classList.toggle('hidden', !showStarRating);
    }
    if (showStarRating) {
      const collected = snap.runCoinsHit ?? 0;
      const available = snap.totalCoinsSpawnedInRun ?? 0;
      const percent = Math.floor(getCoinCollectionRatio(collected, available) * 100);
      const stars = calculateStarRating(collected, available, snap.runStumbles ?? 0);
      const text = `⭐ 通关预估 ${stars}★ · 集币 ${collected}/${available}（${percent}%）`;
      if (text !== this.prevStarRatingText) {
        this.prevStarRatingText = text;
        this.starRatingProgress.textContent = text;
      }
    }

    const showFps = Boolean(snap.showFps);
    if (showFps !== this.prevShowFps) {
      this.prevShowFps = showFps;
      this.fpsEl.classList.toggle('hidden', !showFps);
    }
    if (showFps) {
      const fpsText = `${snap.fps} FPS`;
      if (fpsText !== this.prevFpsText) {
        this.prevFpsText = fpsText;
        this.fpsEl.textContent = fpsText;
      }
    }

    if (isAdventureProgress !== this.prevProgressVisible) {
      this.prevProgressVisible = isAdventureProgress;
      this.progressBarWrap.classList.toggle('hidden', !isAdventureProgress);
      this.progressPctEl.classList.toggle('hidden', !isAdventureProgress);
    }
    if (isAdventureProgress) {
      const ratio = Math.max(0, Math.min(1, snap.distance / snap.targetDistance));
      const scaleStr = `scaleX(${ratio.toFixed(3)})`;
      if (scaleStr !== this.prevProgressScale) {
        this.prevProgressScale = scaleStr;
        this.progressFill.style.transform = scaleStr;
      }
      const pctText = `${Math.round(ratio * 100)}%`;
      if (pctText !== this.prevProgressPct) {
        this.prevProgressPct = pctText;
        this.progressPctEl.textContent = pctText;
      }
    }

    const dailyPace = isDaily && !isPractice && snap.screen === 'PLAYING' ? snap.dailyPace : undefined;
    const showDailyPace = Boolean(dailyPace);
    if (showDailyPace !== this.prevDailyPaceVisible) {
      this.prevDailyPaceVisible = showDailyPace;
      this.dailyPaceEl.classList.toggle('hidden', !showDailyPace);
    }
    if (dailyPace) {
      if (dailyPace.label !== this.prevDailyPaceLabel) {
        this.prevDailyPaceLabel = dailyPace.label;
        this.dailyPaceLabelEl.textContent = dailyPace.label;
      }
      if (dailyPace.detail !== this.prevDailyPaceDetail) {
        this.prevDailyPaceDetail = dailyPace.detail;
        this.dailyPaceDetailEl.textContent = dailyPace.detail;
      }
      if (dailyPace.state !== this.prevDailyPaceState) {
        this.prevDailyPaceState = dailyPace.state;
        this.dailyPaceEl.dataset.state = dailyPace.state;
        this.dailyBestMarkerEl.dataset.state = dailyPace.state;
      }
    }
    const showDailyMarker = dailyPace?.markerRatio !== undefined;
    if (showDailyMarker !== this.prevDailyMarkerVisible) {
      this.prevDailyMarkerVisible = showDailyMarker;
      this.dailyBestMarkerEl.classList.toggle('hidden', !showDailyMarker);
    }
    if (dailyPace?.markerRatio !== undefined) {
      const markerLeft = `${(Math.max(0, Math.min(1, dailyPace.markerRatio)) * 100).toFixed(3)}%`;
      if (markerLeft !== this.prevDailyMarkerLeft) {
        this.prevDailyMarkerLeft = markerLeft;
        this.dailyBestMarkerEl.style.left = markerLeft;
      }
    }

    let actionText = '狂奔';
    let actionTone = 'run';
    if (snap.action === 'RUN') {
      actionText = snap.furyDash ? '🔥 狂暴冲刺' : snap.boosting ? '⚡ 极速冲刺' : '狂奔';
      actionTone = snap.furyDash ? 'fury' : snap.boosting ? 'boost' : 'run';
    } else if (snap.action === 'JUMP') {
      actionText = '跳跃';
      actionTone = 'air';
    } else if (snap.action === 'DOUBLE_JUMP') {
      actionText = '二段空翻';
      actionTone = 'air';
    } else if (snap.action === 'BIRD_FLAP') {
      actionText = '展臂腾空';
      actionTone = 'air';
    } else if (snap.action === 'SLIDE') {
      actionText = '滑铲';
      actionTone = 'slide';
    } else if (snap.action === 'WALL_RUN_L') {
      actionText = '左墙飞檐';
      actionTone = 'wall';
    } else if (snap.action === 'WALL_RUN_R') {
      actionText = '右墙飞檐';
      actionTone = 'wall';
    } else if (snap.action === 'GLIDE') {
      actionText = '滑翔';
      actionTone = 'wall';
    } else if (snap.action === 'STUMBLE') {
      actionText = '⚠ 绊倒';
      actionTone = 'stumble';
    } else if (snap.action === 'DEAD') {
      actionText = '寄了';
      actionTone = 'stumble';
    } else if (snap.action === 'VICTORY') {
      actionText = '通关';
      actionTone = 'boost';
    }
    if (actionText !== this.prevActionText) {
      this.prevActionText = actionText;
      this.actionChip.textContent = actionText;
    }
    if (actionTone !== this.prevActionTone) {
      this.prevActionTone = actionTone;
      this.actionChip.dataset.tone = actionTone;
    }

    if (snap.shieldCharges !== this.prevShield) {
      this.prevShield = snap.shieldCharges;
      this.shieldPill.textContent = `🛡️ ${snap.shieldCharges}`;
      this.shieldPill.classList.toggle('inactive', snap.shieldCharges <= 0);
    }
    if (snap.springsRemaining !== this.prevSpring) {
      this.prevSpring = snap.springsRemaining;
      this.springPill.textContent = `🌀 ${snap.springsRemaining}`;
      this.springPill.classList.toggle('inactive', snap.springsRemaining <= 0);
    }

    // Shield recharge indicator (for Shield Lv.2+)
    const rechargeProg = snap.shieldRechargeProgress ?? 0;
    const showShieldCharge = snap.screen === 'PLAYING' && rechargeProg > 0.005 && rechargeProg < 1;
    if (showShieldCharge !== this.prevShieldChargeVisible) {
      this.prevShieldChargeVisible = showShieldCharge;
      this.shieldChargeWrap.classList.toggle('hidden', !showShieldCharge);
    }
    if (showShieldCharge) {
      const clamped = Math.max(0, Math.min(1, rechargeProg));
      const pctTxt = `🛡️ 护盾充能 ${Math.round(clamped * 100)}%`;
      if (pctTxt !== this.prevShieldChargeText) {
        this.prevShieldChargeText = pctTxt;
        this.shieldChargeText.textContent = pctTxt;
      }
      const scaleStr = `scaleX(${clamped.toFixed(2)})`;
      if (scaleStr !== this.prevShieldChargeScale) {
        this.prevShieldChargeScale = scaleStr;
        this.shieldChargeFill.style.transform = scaleStr;
      }
    }

    if (snap.mildMode !== this.prevMild) {
      this.prevMild = snap.mildMode;
      this.mildChip.textContent = snap.mildMode ? '🧸 温和' : '💀 暗黑';
    }
    if (snap.muted !== this.prevMuted) {
      this.prevMuted = snap.muted;
      this.muteChip.textContent = snap.muted ? '🔇' : '🔊';
    }

    // Opening Sprint Countdown indicator (non-blocking)
    const rawCd = snap.countdownSec ?? 0;
    const now = performance.now();
    let showCountdown = false;
    let cdNumText = '';
    let cdSubText = '';
    let cdIsGo = false;

    if (snap.screen === 'PLAYING') {
      if (rawCd > 0) {
        this.wasCountingDown = true;
        this.goBannerUntil = 0;
        this.countdownPeak = Math.max(this.countdownPeak, rawCd);
        let step: number;
        if (this.countdownPeak > 1.2) {
          step = Math.min(3, Math.max(1, Math.ceil(rawCd)));
        } else {
          const frac = rawCd / Math.max(0.01, this.countdownPeak);
          step = frac > 0.66 ? 3 : frac > 0.33 ? 2 : 1;
        }
        showCountdown = true;
        cdNumText = `${step}`;
        cdSubText = snap.inputHint || '蓄力起跑 · 准备变道与跳跃';
        cdIsGo = false;
      } else if (this.wasCountingDown) {
        this.wasCountingDown = false;
        this.countdownPeak = 0;
        this.goBannerUntil = now + 520;
      }

      if (!showCountdown && now < this.goBannerUntil) {
        showCountdown = true;
        cdNumText = '狂奔!';
        cdSubText = 'GO · 甩开死神 Grimmy！';
        cdIsGo = true;
      }
    } else {
      this.wasCountingDown = false;
      this.countdownPeak = 0;
      this.goBannerUntil = 0;
    }

    if (showCountdown !== this.prevCountdownVisible) {
      this.prevCountdownVisible = showCountdown;
      this.countdownOverlay.classList.toggle('hidden', !showCountdown);
    }
    if (showCountdown) {
      if (cdNumText !== this.prevCountdownNum) {
        this.prevCountdownNum = cdNumText;
        this.countdownNumEl.textContent = cdNumText;
      }
      if (cdSubText !== this.prevCountdownSub) {
        this.prevCountdownSub = cdSubText;
        this.countdownSubEl.textContent = cdSubText;
      }
      if (cdIsGo !== this.prevCountdownGo) {
        this.prevCountdownGo = cdIsGo;
        this.countdownOverlay.classList.toggle('go', cdIsGo);
      }
    }

    // Ahead Hazard Radar bar
    const cue = snap.screen === 'PLAYING' ? snap.hazardCue : null;
    const showRadar = Boolean(cue && cue.dist > 0 && !showCountdown);
    if (showRadar !== this.prevRadarVisible) {
      this.prevRadarVisible = showRadar;
      this.hazardRadar.classList.toggle('hidden', !showRadar);
    }
    if (showRadar && cue) {
      const dirText = cue.laneX <= -1.6 ? '◀ 左道' : cue.laneX >= 1.6 ? '▶ 右道' : '▲ 正前';
      if (dirText !== this.prevRadarDir) {
        this.prevRadarDir = dirText;
        this.radarDirEl.textContent = dirText;
      }
      if (cue.label !== this.prevRadarLabel) {
        this.prevRadarLabel = cue.label;
        this.radarLabelEl.textContent = cue.label;
      }
      const distStr = cue.dist < 10 ? `${cue.dist.toFixed(1)}m` : `${Math.round(cue.dist)}m`;
      if (distStr !== this.prevRadarDist) {
        this.prevRadarDist = distStr;
        this.radarDistEl.textContent = distStr;
      }
      const urg = Math.max(0.08, Math.min(1, cue.urgency));
      const urgScale = `scaleX(${urg.toFixed(2)})`;
      if (urgScale !== this.prevRadarScale) {
        this.prevRadarScale = urgScale;
        this.radarFill.style.transform = urgScale;
      }
      const urgLevel = urg >= 0.72 ? 'critical' : urg >= 0.42 ? 'high' : 'warn';
      if (urgLevel !== this.prevRadarUrgency) {
        this.prevRadarUrgency = urgLevel;
        this.hazardRadar.dataset.urgency = urgLevel;
      }
    }

    // Endless Milestone / New Record banner
    const milestoneText = snap.screen === 'PLAYING' ? snap.endlessMilestone ?? '' : '';
    const showMilestone = Boolean(milestoneText);
    if (showMilestone !== this.prevMilestoneVisible) {
      this.prevMilestoneVisible = showMilestone;
      this.milestoneBanner.classList.toggle('hidden', !showMilestone);
    }
    if (showMilestone && milestoneText !== this.prevMilestoneText) {
      this.prevMilestoneText = milestoneText;
      this.milestoneBanner.textContent = milestoneText;
    }

    // Contextual Parkour Micro-Hint
    const hintText = snap.screen === 'PLAYING' && !showCountdown && !isPractice ? snap.contextualHint ?? '' : '';
    const showHint = Boolean(hintText);
    if (showHint !== this.prevContextHintVisible) {
      this.prevContextHintVisible = showHint;
      this.contextHintEl.classList.toggle('hidden', !showHint);
    }
    if (showHint && hintText !== this.prevContextHintText) {
      this.prevContextHintText = hintText;
      this.contextHintEl.textContent = hintText;
    }

    // Grimmy closeness bar (normalized to 12.5m max pursuit + live AI intent & threat telegraphing)
    const dangerRatio = Math.max(0.05, Math.min(1, (12.5 - snap.grimmyDistance) / 11.6));
    const dangerScale = `scaleX(${dangerRatio.toFixed(2)})`;
    if (dangerScale !== this.prevDangerScale) {
      this.prevDangerScale = dangerScale;
      this.reaperBarFill.style.transform = dangerScale;
    }

    const wavePhase = snap.grimmyWavePhase ?? 'IDLE';
    const isTelegraphOrActive = wavePhase === 'TELEGRAPH' || wavePhase === 'ACTIVE';
    const isRecoiling = Boolean(snap.grimmyRecoiling);

    const reaperLevel: 'safe' | 'danger' | 'critical' =
      snap.grimmyDistance < 2.7 ? 'critical' : snap.grimmyDistance < 4.5 ? 'danger' : 'safe';
    if (!this.prevReaperLevelInit || reaperLevel !== this.prevReaperLevel) {
      this.prevReaperLevelInit = true;
      this.prevReaperLevel = reaperLevel;
      this.reaperMeter.classList.toggle('danger', reaperLevel === 'danger' || reaperLevel === 'critical');
      this.reaperMeter.classList.toggle('critical', reaperLevel === 'critical');
    }
    if (isTelegraphOrActive !== this.prevReaperTelegraph) {
      this.prevReaperTelegraph = isTelegraphOrActive;
      this.reaperMeter.classList.toggle('telegraph', isTelegraphOrActive);
    }
    if (isRecoiling !== this.prevReaperRecoil) {
      this.prevReaperRecoil = isRecoiling;
      this.reaperMeter.classList.toggle('recoil', isRecoiling);
    }

    const laneX = snap.grimmyWaveLaneX ?? 0;
    const laneName = laneX <= -1.6 ? '左道' : laneX >= 1.6 ? '右道' : '中路';
    let reaperText: string;
    if (isTelegraphOrActive && (snap.wardBellSec ?? 0) > 0) {
      reaperText = `🔔 ${laneName}镰刀波 · 驱魂铃可反弹`;
    } else if (wavePhase === 'TELEGRAPH') {
      reaperText = `☠️ 死神蓄力锁【${laneName}】！准备闪避！`;
    } else if (wavePhase === 'ACTIVE') {
      reaperText = `☠️ 死神挥镰横扫【${laneName}】！跃起或变道！`;
    } else if (isRecoiling) {
      reaperText = `☠️ 死神被震退！距离 ${snap.grimmyDistance.toFixed(1)} m`;
    } else if (reaperLevel === 'critical') {
      reaperText = `☠️ 死神举镰贴背！仅距 ${snap.grimmyDistance.toFixed(1)} m！`;
    } else if (reaperLevel === 'danger') {
      reaperText = `☠️ 危险！死神就在身后 ${snap.grimmyDistance.toFixed(1)} m！`;
    } else if (snap.grimmyDistance < 10.2) {
      reaperText = `☠️ 死神紧盯侧翼 · ${snap.grimmyDistance.toFixed(1)} m`;
    } else {
      reaperText = `☠️ 死神暗影游弋 · ${snap.grimmyDistance.toFixed(1)} m`;
    }
    if (reaperText !== this.prevReaperText) {
      this.prevReaperText = reaperText;
      this.reaperText.textContent = reaperText;
    }

    const effectiveWarning = isTelegraphOrActive
      ? Math.max(snap.grimmyWarning, wavePhase === 'ACTIVE' ? 0.62 : 0.45)
      : snap.grimmyWarning;
    const vignetteOpacity = (effectiveWarning * 0.85).toFixed(2);
    if (vignetteOpacity !== this.prevVignetteOpacity) {
      this.prevVignetteOpacity = vignetteOpacity;
      this.vignette.style.opacity = vignetteOpacity;
    }

    // Style Combo multiplier & Near-Miss callout HUD
    const comboCount = snap.comboCount ?? 0;
    const comboMult = snap.comboMultiplier ?? 1.0;
    const comboFresh = snap.comboFreshness ?? 0;
    const comboVisible = comboCount > 0;
    if (comboVisible !== this.prevComboVisible) {
      this.prevComboVisible = comboVisible;
      this.comboCard.classList.toggle('hidden', !comboVisible);
    }
    if (comboVisible) {
      const isHot = comboMult >= 2.0;
      if (isHot !== this.prevComboHot) {
        this.prevComboHot = isHot;
        this.comboCard.classList.toggle('hot', isHot);
      }
      const multText = `🔥 ×${comboMult.toFixed(1)}`;
      if (multText !== this.prevComboMult) {
        this.prevComboMult = multText;
        this.comboMultEl.textContent = multText;
      }
      const subText = `${comboCount} 连击`;
      if (subText !== this.prevComboSub) {
        this.prevComboSub = subText;
        this.comboSubEl.textContent = subText;
      }
      const comboScale = `scaleX(${Math.max(0, Math.min(1, comboFresh)).toFixed(2)})`;
      if (comboScale !== this.prevComboScale) {
        this.prevComboScale = comboScale;
        this.comboBarFill.style.transform = comboScale;
      }
      const trickText = snap.lastTrickLabel || '';
      if (trickText !== this.prevTrickText) {
        this.prevTrickText = trickText;
        if (trickText) {
          this.trickCallout.textContent = trickText;
          this.trickCallout.classList.remove('hidden');
        } else {
          this.trickCallout.classList.add('hidden');
        }
      }
    }

    // Wall-run grip stamina gauge
    const wallVisible = snap.wallStaminaRatio > 0.01;
    if (wallVisible !== this.prevWallVisible) {
      this.prevWallVisible = wallVisible;
      this.wallGaugeWrap.classList.toggle('hidden', !wallVisible);
    }
    if (wallVisible) {
      const wallScale = `scaleX(${Math.max(0, Math.min(1, snap.wallStaminaRatio)).toFixed(2)})`;
      if (wallScale !== this.prevWallScale) {
        this.prevWallScale = wallScale;
        this.wallGaugeFill.style.transform = wallScale;
      }
      const isLow = snap.wallStaminaRatio < 0.35;
      if (isLow !== this.prevWallLow) {
        this.prevWallLow = isLow;
        this.wallGaugeFill.classList.toggle('low', isLow);
      }
      const wallText = `🧗 抓墙体力 (${snap.wallChainCount}/${snap.wallMaxChains})`;
      if (wallText !== this.prevWallText) {
        this.prevWallText = wallText;
        this.wallGaugeText.textContent = wallText;
      }
    }

    // Bounty mission progress
    if (snap.bountyLabel !== this.prevBountyText) {
      this.prevBountyText = snap.bountyLabel;
      this.bountyChip.textContent = snap.bountyLabel;
    }
    if (snap.bountyDone !== this.prevBountyDone) {
      this.prevBountyDone = snap.bountyDone;
      this.bountyChip.classList.toggle('done', snap.bountyDone);
    }

    let stripVisible = false;
    for (const badge of this.powerupBadges) {
      const seconds = snap[badge.config.timer] ?? 0;
      if (seconds > 0) stripVisible = true;
      if (seconds === badge.seconds) continue;
      badge.seconds = seconds;
      badge.element.textContent = seconds > 0 ? `${badge.config.label} ${seconds.toFixed(1)}s` : '';
      badge.element.classList.toggle('hidden', seconds <= 0);
    }
    if (stripVisible !== this.prevPowerupStripVisible) {
      this.prevPowerupStripVisible = stripVisible;
      this.powerupStrip.classList.toggle('hidden', !stripVisible);
    }

    // Pocket Consumable Breakthrough Items strip (diff-cached!)
    const chronoCnt = snap.chronoCharms ?? 0;
    const rocketCnt = snap.rocketStarts ?? 0;
    const totemCnt = snap.reviveTotems ?? 0;
    const totemUsed = Boolean(snap.reviveUsedInRun);
    const pocketVisible = chronoCnt > 0 || rocketCnt > 0 || totemCnt > 0 || totemUsed;
    if (pocketVisible !== this.prevPocketVisible) {
      this.prevPocketVisible = pocketVisible;
      this.pocketStrip.classList.toggle('hidden', !pocketVisible);
    }
    if (pocketVisible) {
      if (chronoCnt !== this.prevChronoCnt) {
        this.prevChronoCnt = chronoCnt;
        this.pocketChronoCnt.textContent = `×${chronoCnt}`;
        this.pocketChronoBtn.disabled = chronoCnt <= 0;
        this.pocketChronoBtn.classList.toggle('empty', chronoCnt <= 0);
      }
      if (rocketCnt !== this.prevRocketCnt) {
        this.prevRocketCnt = rocketCnt;
        this.pocketRocketCnt.textContent = `×${rocketCnt}`;
        this.pocketRocketBtn.disabled = rocketCnt <= 0;
        this.pocketRocketBtn.classList.toggle('empty', rocketCnt <= 0);
      }
      if (totemCnt !== this.prevTotemCnt || totemUsed !== this.prevTotemUsed) {
        this.prevTotemCnt = totemCnt;
        this.prevTotemUsed = totemUsed;
        const totemSpan = this.pocketTotemEl.querySelector('#pocket-totem-cnt');
        if (totemSpan) totemSpan.textContent = totemUsed ? '已触发' : `×${totemCnt}`;
        this.pocketTotemEl.classList.toggle('used', totemUsed || totemCnt <= 0);
      }
    }

    const auraTone = snap.furyDash
      ? 'fury'
      : (snap.ghostCloakSec ?? 0) > 0
      ? 'ghost'
      : (snap.chronoOrbSec ?? 0) > 0
      ? 'chrono'
      : (snap.skyWingsSec ?? 0) > 0 || snap.gliding
      ? 'wings'
      : '';
    if (auraTone !== this.prevAuraTone) {
      this.prevAuraTone = auraTone;
      if (auraTone) {
        this.root.dataset.aura = auraTone;
      } else {
        delete this.root.dataset.aura;
      }
    }

    // Subtle edge speed-lines during FuryDash, Boost, Glide, high-speed sprint (>=25m/s), or hot x2.0+ Style Combo
    const highSpeedFrac = Math.max(0, Math.min(0.45, (snap.speed - 25) * 0.06));
    const speedIntensity = snap.furyDash
      ? 0.96
      : snap.boosting
      ? 0.92
      : snap.gliding
      ? 0.62
      : comboMult >= 2.0
      ? Math.max(0.52, highSpeedFrac)
      : highSpeedFrac;
    const speedOpacity = speedIntensity.toFixed(2);
    if (speedOpacity !== this.prevSpeedOpacity) {
      this.prevSpeedOpacity = speedOpacity;
      this.speedLines.style.opacity = speedOpacity;
    }

    // Softly dim bottom-left controls hint after opening sprint so viewport stays crisp
    const controlsFaded = snap.distance > 65;
    if (controlsFaded !== this.prevControlsFaded) {
      this.prevControlsFaded = controlsFaded;
      this.controlsHint.classList.toggle('faded', controlsFaded);
    }
  }

  spawnFloatingPopup(xPct: number, yPct: number, text: string, accent: 'gold' | 'cyan' | 'red' | 'green' = 'gold'): void {
    while (this.floatingHost.childElementCount >= 10) {
      this.floatingHost.firstElementChild?.remove();
    }
    const el = document.createElement('div');
    el.className = `float-pop float-${accent}`;
    el.textContent = text;
    el.style.left = `${xPct.toFixed(1)}%`;
    el.style.top = `${yPct.toFixed(1)}%`;
    this.floatingHost.appendChild(el);
    setTimeout(() => el.remove(), 820);
  }

  showToast(message: string, accent: 'gold' | 'cyan' | 'red' | 'green' = 'gold'): void {
    while (this.toastHost.childElementCount >= 2) {
      this.toastHost.firstElementChild?.remove();
    }
    const el = document.createElement('div');
    el.className = `toast-item toast-${accent}`;
    el.textContent = message;
    this.toastHost.appendChild(el);
    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => el.remove(), 320);
    }, 1850);
  }

  formatSummaryHeadline(summary: RunSummary, mildMode: boolean): { title: string; subtitle: string } {
    if (summary.victory) {
      return {
        title: `🎉 逃出生天！${'★'.repeat(summary.starsEarned)}${'☆'.repeat(3 - summary.starsEarned)}`,
        subtitle: '死神 Grimmy 气得直跺脚，你冲过了终点传送门！',
      };
    }
    const cause = summary.deathCause ?? 'SLICED';
    const tag = summary.deathByReaper
      ? mildMode
        ? '被小死神抓到了'
        : '死神镰刀收割'
      : mildMode
      ? DEATH_CAUSE_LABEL[cause].mild
      : DEATH_CAUSE_LABEL[cause].dark;
    return {
      title: `☠️ ${tag}`,
      subtitle: pickDeathQuote(cause, summary.deathByReaper, mildMode),
    };
  }
}
