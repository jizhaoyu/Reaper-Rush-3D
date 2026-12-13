import {
  CONSUMABLE_CATALOG,
  CONSUMABLE_MAX_STACK,
  DEFAULT_USER_PREFERENCES,
  POWERUP_META,
  SKILL_CATALOG,
  SKIN_CATALOG,
  WORLD_META,
  getWorldStageCount,
} from '../core/constants';
import {
  getSkillNextCost,
  persistSaveData,
  purchaseConsumable,
  purchaseOrEquipSkin,
  purchaseSkillUpgrade,
  resetSaveData,
  resolveQuickPlayTarget,
  sanitizeConsumables,
  sanitizeUserPreferences,
  updateUserPreferences,
} from '../core/storage';
import { ADVENTURE_LEVELS, getAdventureLevel, getLevelsForWorld } from '../world/levelBlueprints';
import { DEATH_CAUSE_LABEL, TRAP_DISPLAY_NAME, pickCounterplayTip } from './deathQuotes';
import type { ConsumableId, GameMode, RunSummary, SaveData, SkillId, SkinId, TouchControlsMode, UserPreferences, WorldId } from '../core/types';
import type { AppScreenState, HudSnapshot } from '../game/RunningFredGame';
import type { HudController } from './hudController';
import { ArchiveController } from './archiveController';
import { RUN_ACHIEVEMENTS, sanitizeRunArchive } from '../core/runArchive';
import { getAdventureFinishDistance } from '../core/starRating';
import { getDailyChallenge, sanitizeDailyChallenges, type DailyChallengeDescriptor, type DailyChallengeScore } from '../core/dailyChallenge';
import { handleModalKeyDown, restoreModalFocus } from './modalFocus';
import { getDailyEntryStatus, getDailyResultFeedback } from '../core/dailyFeedback';
import { SCENERY_CATALOG, getSceneryForWorld, type SceneryId } from '../world/sceneryCatalog';
import './scenery.css';
import { emblemSvg } from '../assets/pickupEmblems';
import type { PowerupKind } from '../core/types';

const SHOP_TABS = ['skills', 'items', 'skins', 'guide'] as const;
type ShopTab = typeof SHOP_TABS[number];
const PICKUPS = Object.keys(POWERUP_META) as PowerupKind[];

const WORLD_ICONS: Record<WorldId, string> = {
  manor: '🏰',
  caves: '🌋',
  stakes: '🗼',
  trials: '⚔️',
};

const SKILL_TIER_NOTES: Record<SkillId, [string, string, string, string]> = {
  doubleJump: ['Lv.0 未解锁', '基础二段跳', '高度+12% · 空控+12%', '高度+22% · 起跳微冲刺'],
  shield: ['未携带护盾', '开局 1 次致命抵挡', '每 450m 自动充能', '每 320m 充能 · 碎障+10💀'],
  safetySpring: ['未携带弹簧', '每局 1 次深渊自救', '每局 2 次深渊自救', '3 次自救 · 1.5s 无敌'],
  magnet: ['无自动吸币', '4.2m 半径吸币', '6.5m 半径吸币', '9.2m 全赛道强力吸币'],
  fastRecovery: ['0.75s 绊倒硬直', '0.55s 硬直 · 死神减追', '0.40s 硬直 · 大幅减追', '0.28s 瞬起 · 几乎不减速'],
};

export interface MenuCallbacks {
  getSave: () => SaveData;
  getSnapshot?: () => HudSnapshot;
  getSelectedScenery?: (world: WorldId) => SceneryId;
  onSelectScenery?: (world: WorldId, id: SceneryId) => void;
  onStartDailyChallenge: (descriptor: DailyChallengeDescriptor) => void;
  onSaveUpdated: () => void;
  onApplyPreferences?: (prefs: UserPreferences) => void;
  onStartRun: (mode: GameMode, world: WorldId, stage: number) => void;
  onStartPractice: () => void;
  onFailurePractice?: () => void;
  onEnterScreen: (screen: 'MENU' | 'SHOP' | 'LEVELS') => void;
  onPreviewSkin: (skin: SkinId) => void;
  onFlipShopAvatar: () => void;
  onToggleMild: () => void;
  onToggleMute: () => void;
  onToggleQuality: () => void;
  onResume: () => void;
  onRestart: () => void;
  onNewRoute: () => void;
  onNextStage: () => void;
  onToast: (msg: string, accent?: 'gold' | 'cyan' | 'red' | 'green') => void;
  onSoundShop: () => void;
  onPreviewSfx?: () => void;
}

declare global {
  interface Window {
    desktopApp?: {
      isElectron: boolean;
      toggleFullscreen: () => Promise<boolean>;
      isFullscreen: () => Promise<boolean>;
      quit: () => void;
    };
  }
}

export class MenuController {
  private readonly mainMenu: HTMLElement;
  private readonly levelsOverlay: HTMLElement;
  private readonly shopOverlay: HTMLElement;
  private readonly settingsOverlay: HTMLElement;
  private readonly pauseOverlay: HTMLElement;
  private readonly resultOverlay: HTMLElement;
  private readonly dailyOverlay: HTMLElement;
  private readonly archiveOverlay: HTMLElement;
  private readonly archive: ArchiveController;

  private currentScreen: AppScreenState = 'MENU';
  private activeWorldTab: WorldId = 'manor';
  private readonly scenerySelections: Partial<Record<WorldId, SceneryId>> = {};
  private activeShopTab: ShopTab = 'skills';
  private previewedSkin: SkinId;
  private resetConfirmArmed = false;
  private resetConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private settingsOpen = false;
  private settingsReturnScreen: 'MENU' | 'PAUSED' = 'MENU';
  private settingsReturnFocusId = '#btn-menu-settings';
  private trackLoading = true;
  private dailyDescriptor: DailyChallengeDescriptor | null = null;
  private dailyReturnFocus: HTMLElement | null = null;
  private screenReturnFocus: HTMLElement | null = null;
  private dailyRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private dailyEntrySignature = '';

  // Settings DOM refs (updated in place without rebuilding so slider dragging stays smooth)
  private readonly bgmSlider: HTMLInputElement;
  private readonly sfxSlider: HTMLInputElement;
  private readonly bgmValEl: HTMLElement;
  private readonly sfxValEl: HTMLElement;
  private readonly setMuteBtn: HTMLButtonElement;
  private readonly setShakeBtn: HTMLButtonElement;
  private readonly setCountdownBtn: HTMLButtonElement;
  private readonly setFpsBtn: HTMLButtonElement;
  private readonly setQualityBtn: HTMLButtonElement;
  private readonly setMildBtn: HTMLButtonElement;
  private readonly touchModeBtns: NodeListOf<HTMLButtonElement>;

  constructor(
    container: HTMLElement,
    private readonly hud: HudController,
    private readonly cb: MenuCallbacks
  ) {
    const initialSave = this.cb.getSave();
    this.activeWorldTab = resolveQuickPlayTarget(initialSave).world;
    this.previewedSkin = initialSave.equippedSkin;

    // 1. Main Menu (Left-aligned Gothic Arcade panel so 3D Fred & Grimmy shine on the right!)
    this.mainMenu = document.createElement('div');
    this.mainMenu.id = 'screen-menu';
    this.mainMenu.className = 'overlay-menu';
    this.mainMenu.innerHTML = `
      <div class="menu-rail">
        <div class="brand-badge">RUNNING FRED · 逃离死神</div>
        <h1 class="game-title" id="menu-title">狂奔费雷德</h1>
        <p class="game-tagline">死神 Grimmy 紧追在后！横跨四大主题世界与 ${ADVENTURE_LEVELS.length} 大特色关卡，或在难度无限飙升的无尽模式挑战人类反应极限！</p>

        <div class="wallet-strip">
          <span>💀 骷髅币：<strong id="menu-wallet">80</strong></span>
          <span class="wallet-skin">当前皮肤：<strong id="menu-skin-name">经典费雷德</strong></span>
        </div>

        <div class="menu-progress-strip" id="menu-progress-strip">
          <span>⭐ 冒险总星：<strong id="menu-stars-total">0 / ${ADVENTURE_LEVELS.length * 3}</strong></span>
          <span>⚡ 技能总级：<strong id="menu-skills-total">1 / 15</strong></span>
          <span>♾️ 无尽最佳：<strong id="menu-endless-best">0 m</strong></span>
        </div>

        <div class="menu-bag-strip" id="menu-bag-strip">
          🎒 破关库存：<strong>💖×1</strong> · <strong>⏳×1</strong> · <strong>🚀×1</strong>
        </div>

        <div class="menu-actions">
          <button type="button" class="btn-primary btn-glow" id="btn-quick-play" data-run-start>🔥 极速开跑（继续冒险）</button>
          <div class="menu-quick-row">
            <button type="button" class="btn-secondary" id="btn-quick-endless" data-run-start>♾️ 无限加速无尽</button>
            <button type="button" class="btn-secondary" id="btn-open-levels">🏰 选关 (${ADVENTURE_LEVELS.length} 关)</button>
          </div>
          <button type="button" class="btn-secondary btn-practice-entry" id="btn-start-practice" data-run-start>🎮 操作训练 <span>跳跃 · 滑铲 · 蹬墙</span></button>
          <button type="button" class="btn-secondary btn-daily-entry" id="btn-open-daily"><span id="menu-daily-title">每日挑战 · 约 600 米</span><span id="menu-daily-detail">统一技能 · 首通 +100</span></button>
          <button type="button" class="btn-secondary btn-shop-entry" id="btn-open-shop">
            <span>🛒 换装、技能与破关道具</span>
            <span class="shop-ready-badge hidden" id="menu-shop-badge">可强化!</span>
          </button>
          <button type="button" class="btn-secondary btn-archive-entry" id="btn-open-archive">
            <span>📖 逃亡档案与成就</span>
            <span id="menu-archive-progress">0 / 6 解锁</span>
          </button>
        </div>
        <p class="track-load-status" data-track-status role="status" aria-live="polite">正在准备赛道，可先逛商店或调整设置……</p>

        <div class="menu-toggles">
          <button type="button" class="btn-pill" id="btn-menu-mild" aria-pressed="false">💀 暗黑模式（点此切温和）</button>
          <button type="button" class="btn-pill" id="btn-menu-mute" aria-pressed="false">🔊 音效开启</button>
          <button type="button" class="btn-pill" id="btn-menu-quality" aria-pressed="true">✨ 画质：高</button>
          <button type="button" class="btn-pill btn-settings-entry" id="btn-menu-settings">⚙️ 设置</button>
        </div>

        <div class="desktop-actions hidden" id="desktop-actions">
          <button type="button" class="btn-ghost" id="btn-fullscreen">⛶ 切换全屏 (F11)</button>
          <button type="button" class="btn-ghost btn-danger-ghost" id="btn-quit">⏻ 退出桌面端</button>
        </div>

        <div class="menu-footer-keys">
          <span><b>A/D</b> 连续压弯</span>
          <span><b>W / Space</b> 跳 · 二段跳</span>
          <span><b>S / Shift</b> 滑铲 · 速降</span>
          <span><b>贴墙起跳</b> 飞檐走壁</span>
        </div>
      </div>
    `;

    // 2. Worlds & Levels Selector
    this.levelsOverlay = document.createElement('div');
    this.levelsOverlay.id = 'screen-levels';
    this.levelsOverlay.className = 'overlay-modal hidden';
    this.levelsOverlay.setAttribute('role', 'dialog');
    this.levelsOverlay.setAttribute('aria-modal', 'true');
    this.levelsOverlay.setAttribute('aria-label', '选择世界与关卡');

    // 3. 3D Live Dressing Room Shop (Right panel, leaving Left viewport completely open for 3D Fred!)
    this.shopOverlay = document.createElement('div');
    this.shopOverlay.id = 'screen-shop';
    this.shopOverlay.className = 'overlay-shop hidden';
    this.shopOverlay.setAttribute('role', 'dialog');
    this.shopOverlay.setAttribute('aria-modal', 'true');
    this.shopOverlay.setAttribute('aria-label', '死神黑市商店');

    // 4. Settings Modal (accessible from both Main Menu & Pause Overlay)
    this.settingsOverlay = document.createElement('div');
    this.settingsOverlay.id = 'screen-settings';
    this.settingsOverlay.className = 'overlay-modal hidden';
    this.settingsOverlay.setAttribute('role', 'dialog');
    this.settingsOverlay.setAttribute('aria-modal', 'true');
    this.settingsOverlay.setAttribute('aria-label', '游戏设置');
    this.settingsOverlay.innerHTML = `
      <div class="modal-card settings-card">
        <div class="modal-header">
          <div>
            <h2>⚙️ 游戏设置</h2>
            <p class="modal-sub">自由调节音频混音、画面震动、起跑倒计时与虚拟触控按键（Esc 返回）</p>
          </div>
          <button type="button" class="btn-ghost" id="btn-settings-close">✓ 返回 (Esc)</button>
        </div>

        <div class="settings-section">
          <div class="settings-section-title">🔊 音频与混音</div>

          <div class="setting-row setting-slider-row">
            <div class="setting-meta">
              <label for="set-bgm-vol">背景音乐音量 (BGM)</label>
              <span class="setting-hint">独立控制配乐强弱，保留机关警示声</span>
            </div>
            <div class="setting-slider-wrap">
              <input type="range" id="set-bgm-vol" class="setting-range" min="0" max="100" step="1" value="72" aria-label="背景音乐音量" />
              <span class="setting-val" id="set-bgm-val">72%</span>
            </div>
          </div>

          <div class="setting-row setting-slider-row">
            <div class="setting-meta">
              <label for="set-sfx-vol">游戏音效音量 (SFX)</label>
              <span class="setting-hint">控制跳跃、滑铲、机关提示与金币音效</span>
            </div>
            <div class="setting-slider-wrap">
              <input type="range" id="set-sfx-vol" class="setting-range" min="0" max="100" step="1" value="100" aria-label="游戏音效音量" />
              <span class="setting-val" id="set-sfx-val">100%</span>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-meta">
              <span class="setting-name">总静音开关 (M)</span>
              <span class="setting-hint">一键静音或恢复全部声音输出</span>
            </div>
            <button type="button" class="setting-toggle" id="set-mute-toggle" aria-pressed="false">🔊 声音开启</button>
          </div>
        </div>

        <div class="settings-section">
          <div class="settings-section-title">🎮 操控、舒适度与画质</div>

          <div class="setting-row">
            <div class="setting-meta">
              <span class="setting-name">镜头震动反馈</span>
              <span class="setting-hint">重砸落地、碎盾与爆桶时的屏幕震感</span>
            </div>
            <button type="button" class="setting-toggle on" id="set-shake-toggle" aria-pressed="true">💥 开启</button>
          </div>

          <div class="setting-row">
            <div class="setting-meta">
              <span class="setting-name">开局蓄力倒计时</span>
              <span class="setting-hint">起跑前短暂缓冲视角，避免盲撞开局机关</span>
            </div>
            <button type="button" class="setting-toggle on" id="set-countdown-toggle" aria-pressed="true">⏱️ 开启</button>
          </div>

          <div class="setting-row">
            <div class="setting-meta">
              <span class="setting-name">显示实时帧率 (FPS)</span>
              <span class="setting-hint">在屏幕右上角显示性能帧数（默认关闭保持界面简洁）</span>
            </div>
            <button type="button" class="setting-toggle" id="set-fps-toggle" aria-pressed="false">📊 关闭</button>
          </div>

          <div class="setting-row">
            <div class="setting-meta">
              <span class="setting-name">屏幕虚拟触控按键</span>
              <span class="setting-hint">左侧左右转向 + 右侧跳跃/滑铲触控区</span>
            </div>
            <div class="setting-seg" role="group" aria-label="虚拟触控按键模式">
              <button type="button" class="seg-btn active" data-touch-mode="auto">自动</button>
              <button type="button" class="seg-btn" data-touch-mode="on">始终显示</button>
              <button type="button" class="seg-btn" data-touch-mode="off">关闭</button>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-meta">
              <span class="setting-name">3D 渲染画质</span>
              <span class="setting-hint">高画质开启实时阴影与全量氛围粒子</span>
            </div>
            <button type="button" class="setting-toggle on" id="set-quality-toggle" aria-pressed="true">✨ 高画质</button>
          </div>

          <div class="setting-row">
            <div class="setting-meta">
              <span class="setting-name">画面表现模式 (G)</span>
              <span class="setting-hint">温和模式将死亡特效替换为喜剧积木/星星</span>
            </div>
            <button type="button" class="setting-toggle" id="set-mild-toggle" aria-pressed="false">💀 卡通暗黑</button>
          </div>
        </div>

        <div class="settings-footer">
          <span class="shop-tip">所有更改会实时生效并自动保存</span>
          <button type="button" class="btn-ghost" id="btn-settings-defaults">↺ 恢复默认偏好</button>
        </div>
      </div>
    `;

    // 5. Pause Overlay
    this.pauseOverlay = document.createElement('div');
    this.pauseOverlay.id = 'screen-pause';
    this.pauseOverlay.className = 'overlay-center hidden';
    this.pauseOverlay.setAttribute('role', 'dialog');
    this.pauseOverlay.setAttribute('aria-modal', 'true');
    this.pauseOverlay.setAttribute('aria-label', '游戏暂停');
    this.pauseOverlay.innerHTML = `
      <div class="modal-card compact-card">
        <h2>⏸ 游戏暂停</h2>
        <p class="modal-sub">喘口气，死神 Grimmy 正在原地擦镰刀……</p>
        <div class="pause-rules" id="pause-rules"></div>
        <p class="pause-input-hint" id="pause-input-hint"></p>
        <div class="modal-stack">
          <button type="button" class="btn-primary" id="btn-pause-resume">▶ 继续狂奔 (Esc)</button>
          <button type="button" class="btn-secondary" id="btn-pause-restart" data-run-start>🔄 原路线重试 (R)</button>
          <button type="button" class="btn-secondary" id="btn-pause-settings">⚙️ 设置（音量 / 震动 / 触控）</button>
          <button type="button" class="btn-pill" id="btn-pause-mild">切换温和模式 (G)</button>
          <button type="button" class="btn-pill" id="btn-pause-quality">✨ 画质：高</button>
          <button type="button" class="btn-ghost" id="btn-pause-menu">🏠 返回主菜单</button>
        </div>
      </div>
    `;

    // 6. Run Result / Death Summary Overlay
    this.resultOverlay = document.createElement('div');
    this.resultOverlay.id = 'screen-result';
    this.resultOverlay.className = 'overlay-center hidden';
    this.resultOverlay.setAttribute('role', 'dialog');
    this.resultOverlay.setAttribute('aria-modal', 'true');
    this.resultOverlay.setAttribute('aria-label', '本局结算');

    this.dailyOverlay = document.createElement('div');
    this.dailyOverlay.id = 'screen-daily';
    this.dailyOverlay.className = 'overlay-modal hidden';
    this.dailyOverlay.setAttribute('role', 'dialog');
    this.dailyOverlay.setAttribute('aria-modal', 'true');
    this.dailyOverlay.setAttribute('aria-label', '每日挑战详情');

    container.append(
      this.mainMenu,
      this.levelsOverlay,
      this.shopOverlay,
      this.pauseOverlay,
      this.settingsOverlay,
      this.resultOverlay,
      this.dailyOverlay
    );
    this.archive = new ArchiveController(container, this.cb.getSave);
    this.archiveOverlay = container.querySelector('#screen-archive')!;
    // The window gameplay listener must never receive gestures made inside a dialog.
    for (const panel of [this.levelsOverlay, this.shopOverlay, this.pauseOverlay, this.settingsOverlay, this.resultOverlay, this.dailyOverlay, this.archiveOverlay]) {
      for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
        panel.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
      }
    }

    this.bgmSlider = this.settingsOverlay.querySelector('#set-bgm-vol') as HTMLInputElement;
    this.sfxSlider = this.settingsOverlay.querySelector('#set-sfx-vol') as HTMLInputElement;
    this.bgmValEl = this.settingsOverlay.querySelector('#set-bgm-val')!;
    this.sfxValEl = this.settingsOverlay.querySelector('#set-sfx-val')!;
    this.setMuteBtn = this.settingsOverlay.querySelector('#set-mute-toggle') as HTMLButtonElement;
    this.setShakeBtn = this.settingsOverlay.querySelector('#set-shake-toggle') as HTMLButtonElement;
    this.setCountdownBtn = this.settingsOverlay.querySelector('#set-countdown-toggle') as HTMLButtonElement;
    this.setFpsBtn = this.settingsOverlay.querySelector('#set-fps-toggle') as HTMLButtonElement;
    this.setQualityBtn = this.settingsOverlay.querySelector('#set-quality-toggle') as HTMLButtonElement;
    this.setMildBtn = this.settingsOverlay.querySelector('#set-mild-toggle') as HTMLButtonElement;
    this.touchModeBtns = this.settingsOverlay.querySelectorAll<HTMLButtonElement>('[data-touch-mode]');

    this.bindStaticEvents();
    this.renderLevelsPanel(initialSave);
    this.renderShopPanel(initialSave);
    this.refreshAll();
    this.scheduleDailyRefresh();
  }

  private refreshDailyEntry(): void {
    const descriptor = getDailyChallenge();
    const status = getDailyEntryStatus(descriptor, this.cb.getSave().dailyChallenges);
    const signature = `${descriptor.dateKey}|${status.state}|${status.title}|${status.detail}`;
    if (signature === this.dailyEntrySignature) return;
    this.dailyEntrySignature = signature;
    const entry = this.mainMenu.querySelector<HTMLElement>('#btn-open-daily')!;
    entry.dataset.state = status.state;
    entry.querySelector('#menu-daily-title')!.textContent = status.title;
    entry.querySelector('#menu-daily-detail')!.textContent = status.detail;
    entry.title = `${descriptor.dateKey} · ${status.title} · ${status.detail}`;
  }

  private scheduleDailyRefresh(): void {
    if (this.dailyRefreshTimer !== null) clearTimeout(this.dailyRefreshTimer);
    // One calendar timer keeps the visible menu current without polling the game loop.
    const today = getDailyChallenge();
    const nextMidnight = Date.parse(`${today.dateKey}T00:00:00+08:00`) + 86400000;
    this.dailyRefreshTimer = setTimeout(this.handleDailyCalendarChange, Math.max(50, nextMidnight - Date.now() + 50));
  }

  private handleDailyCalendarChange = (): void => {
    if (!document.hidden && this.currentScreen === 'MENU') this.refreshDailyEntry();
    this.scheduleDailyRefresh();
  };

  setTrackLoading(loading: boolean): void {
    this.trackLoading = loading;
    this.syncRunStartButtons();
  }

  private syncRunStartButtons(): void {
    // Dynamic level/result panels use the same readiness gate as the main menu.
    for (const panel of [this.mainMenu, this.levelsOverlay, this.pauseOverlay, this.resultOverlay, this.dailyOverlay]) {
      panel.querySelectorAll<HTMLButtonElement>('[data-run-start]').forEach((button) => {
        const locked = button.dataset.runLocked === 'true';
        button.disabled = this.trackLoading || locked;
        button.setAttribute('aria-busy', String(this.trackLoading));
        if (this.trackLoading) {
          button.title = '赛道正在准备，请稍候';
        } else {
          button.removeAttribute('title');
        }
      });
      panel.querySelectorAll<HTMLElement>('[data-track-status]').forEach((status) => {
        status.classList.toggle('hidden', !this.trackLoading);
      });
    }
  }

  private runWhenReady(action: () => void): void {
    if (this.trackLoading) {
      this.cb.onToast('赛道正在准备，请稍候', 'cyan');
      return;
    }
    action();
  }

  private commitPreferences(patch: Partial<UserPreferences>): UserPreferences {
    const save = this.cb.getSave();
    const next = updateUserPreferences(save, patch);
    this.cb.onApplyPreferences?.(next);
    this.hud.setTouchControlsMode(next.touchControls);
    this.syncSettingsControls(save);
    return next;
  }

  private openSettings(from: 'MENU' | 'PAUSED'): void {
    this.settingsOpen = true;
    this.settingsReturnScreen = from;
    this.settingsReturnFocusId = from === 'PAUSED' ? '#btn-pause-settings' : '#btn-menu-settings';
    if (from === 'PAUSED') {
      this.pauseOverlay.classList.add('hidden');
    }
    this.syncSettingsControls(this.cb.getSave());
    this.settingsOverlay.classList.remove('hidden');
    requestAnimationFrame(() => {
      (this.settingsOverlay.querySelector('#btn-settings-close') as HTMLElement | null)?.focus();
    });
  }

  hasModalInteraction(): boolean {
    return this.settingsOpen || this.dailyDescriptor !== null || this.archive.isOpen ||
      this.currentScreen === 'LEVELS' || this.currentScreen === 'SHOP' ||
      !this.resultOverlay.classList.contains('hidden');
  }

  private getModalRoot(): HTMLElement | null {
    if (this.archive.isOpen) return this.archiveOverlay;
    if (this.settingsOpen) return this.settingsOverlay;
    if (this.dailyDescriptor) return this.dailyOverlay;
    if (this.currentScreen === 'LEVELS') return this.levelsOverlay;
    if (this.currentScreen === 'SHOP') return this.shopOverlay;
    if (!this.resultOverlay.classList.contains('hidden')) return this.resultOverlay;
    if (this.currentScreen === 'PAUSED') return this.pauseOverlay;
    return null;
  }

  private formatDailyScore(score: DailyChallengeScore): string {
    return `${score.completed ? '已完成' : '未完成'} · ${score.distance.toFixed(1)} m · 收集 ${score.coins} 枚 · 绊倒 ${score.stumbles} 次 · 最高 ${score.maxCombo} 连击`;
  }

  private openDailyChallenge(): void {
    const descriptor = getDailyChallenge();
    this.dailyDescriptor = descriptor;
    this.dailyReturnFocus = document.activeElement as HTMLElement | null;
    const daily = sanitizeDailyChallenges(this.cb.getSave().dailyChallenges);
    const record = daily.records[descriptor.dateKey];
    const rewarded = daily.rewardedDates.includes(descriptor.dateKey);
    this.dailyOverlay.innerHTML = `
      <div class="modal-card daily-card">
        <div class="modal-header"><div><h2>每日挑战</h2><p class="modal-sub">${descriptor.dateKey} · 上海时间每日零点更新</p></div><button type="button" class="btn-ghost" id="btn-daily-close">返回 (Esc)</button></div>
        <div class="daily-route"><strong>${WORLD_META[descriptor.world].name}</strong><span>第 2 关主题 · 路线约 600 m</span><small>冲过 ${descriptor.finishDistance.toFixed(1)} m 终点完成挑战</small></div>
        <ul class="daily-rules"><li>所有玩家使用同一天的固定路线与死神攻击序列。</li><li>统一基础二段跳；护盾、弹簧、磁铁、恢复升级均不生效。</li><li>禁用随身道具和自动图腾，不消耗库存；统一起跑倒计时。</li><li>当日首次完成奖励 100 骷髅币；重复挑战可刷新最佳，不再重复领奖。</li><li>成绩依次比较：完成、失败时距离、收集数、较少绊倒、最高连击。</li><li>跨零点仍按开局日期结算，重试继续本条路线。</li></ul>
        <div class="daily-best"><strong>${record ? '当日个人最佳' : '当日尚无挑战记录'}</strong><p>${record ? this.formatDailyScore(record.best) : '完成第一局，留下今天的成绩。'}</p><span>${rewarded ? '当日首通奖励已领取' : '当日首通奖励待领取：100 骷髅币'}</span></div>
        <p class="daily-note">每日成绩独立保存，不计普通冒险星数、无尽纪录或逃亡档案。局内收集用于挑战成绩，仅首通奖励计入钱包。</p>
        <button type="button" class="btn-primary btn-glow" id="btn-daily-start" data-run-start>开始今日挑战</button>
        <p class="track-load-status hidden" data-track-status role="status">赛道正在准备，请稍候……</p>
      </div>`;
    this.dailyOverlay.classList.remove('hidden');
    this.dailyOverlay.querySelector('#btn-daily-close')!.addEventListener('click', () => this.closeDailyChallenge());
    this.dailyOverlay.querySelector('#btn-daily-start')!.addEventListener('click', () => this.runWhenReady(() => {
      const startDescriptor = getDailyChallenge();
      const returnFocus = this.dailyReturnFocus;
      this.closeDailyChallenge(false);
      this.screenReturnFocus = returnFocus;
      if (startDescriptor.dateKey !== descriptor.dateKey) this.cb.onToast('每日挑战已更新，开始今天的新路线。', 'cyan');
      this.cb.onStartDailyChallenge(startDescriptor);
    }));
    this.syncRunStartButtons();
    this.dailyOverlay.querySelector<HTMLElement>('#btn-daily-close')?.focus();
  }

  private closeDailyChallenge(restoreFocus = true): void {
    this.dailyDescriptor = null;
    this.dailyOverlay.classList.add('hidden');
    if (restoreFocus) restoreModalFocus(this.dailyReturnFocus);
    this.dailyReturnFocus = null;
  }

  private closeSettings(): void {
    if (!this.settingsOpen) return;
    this.settingsOpen = false;
    this.settingsOverlay.classList.add('hidden');
    if (this.settingsReturnScreen === 'PAUSED' && this.currentScreen === 'PAUSED') {
      this.pauseOverlay.classList.remove('hidden');
      requestAnimationFrame(() => {
        (this.pauseOverlay.querySelector(this.settingsReturnFocusId) as HTMLElement | null)?.focus();
      });
    } else if (this.currentScreen === 'MENU') {
      requestAnimationFrame(() => {
        (this.mainMenu.querySelector(this.settingsReturnFocusId) as HTMLElement | null)?.focus();
      });
    }
  }

  private syncSettingsControls(save: SaveData): void {
    const prefs = sanitizeUserPreferences(save.preferences, DEFAULT_USER_PREFERENCES);
    const bgmPct = Math.round(prefs.bgmVolume * 100);
    const sfxPct = Math.round(prefs.sfxVolume * 100);
    if (document.activeElement !== this.bgmSlider) {
      this.bgmSlider.value = String(bgmPct);
    }
    if (document.activeElement !== this.sfxSlider) {
      this.sfxSlider.value = String(sfxPct);
    }
    this.bgmValEl.textContent = `${bgmPct}%`;
    this.sfxValEl.textContent = `${sfxPct}%`;

    this.setMuteBtn.textContent = save.muted ? '🔇 已静音' : '🔊 声音开启';
    this.setMuteBtn.classList.toggle('on', !save.muted);
    this.setMuteBtn.setAttribute('aria-pressed', String(!save.muted));

    this.setShakeBtn.textContent = prefs.cameraShake ? '💥 已开启' : '🔕 已关闭';
    this.setShakeBtn.classList.toggle('on', prefs.cameraShake);
    this.setShakeBtn.setAttribute('aria-pressed', String(prefs.cameraShake));

    this.setCountdownBtn.textContent = prefs.startCountdown ? '⏱️ 已开启 (3·2·1)' : '⚡ 立即起跑';
    this.setCountdownBtn.classList.toggle('on', prefs.startCountdown);
    this.setCountdownBtn.setAttribute('aria-pressed', String(prefs.startCountdown));

    const showFps = Boolean(prefs.showFps);
    this.setFpsBtn.textContent = showFps ? '📊 已显示' : '📊 已隐藏';
    this.setFpsBtn.classList.toggle('on', showFps);
    this.setFpsBtn.setAttribute('aria-pressed', String(showFps));

    const isHighQ = (save.graphicsQuality ?? 'high') === 'high';
    this.setQualityBtn.textContent = isHighQ ? '✨ 高画质（阴影+粒子）' : '⚡ 流畅（高帧率）';
    this.setQualityBtn.classList.toggle('on', isHighQ);
    this.setQualityBtn.setAttribute('aria-pressed', String(isHighQ));

    this.setMildBtn.textContent = save.mildMode ? '🧸 温和喜剧模式' : '💀 卡通暗黑模式';
    this.setMildBtn.classList.toggle('on', save.mildMode);
    this.setMildBtn.setAttribute('aria-pressed', String(save.mildMode));

    this.touchModeBtns.forEach((btn) => {
      const active = btn.dataset.touchMode === prefs.touchControls;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  private bindStaticEvents(): void {
    this.mainMenu.querySelector('#btn-quick-play')!.addEventListener('click', () => {
      const target = resolveQuickPlayTarget(this.cb.getSave());
      this.runWhenReady(() => this.cb.onStartRun(target.mode, target.world, target.stage));
    });

    this.mainMenu.querySelector('#btn-quick-endless')!.addEventListener('click', () => {
      const target = resolveQuickPlayTarget(this.cb.getSave());
      this.runWhenReady(() => this.cb.onStartRun('endless', target.world, 1));
    });

    this.mainMenu.querySelector('#btn-start-practice')!.addEventListener('click', () => {
      this.runWhenReady(() => this.cb.onStartPractice());
    });
    this.mainMenu.querySelector('#btn-open-daily')!.addEventListener('click', () => this.openDailyChallenge());
    this.dailyOverlay.addEventListener('click', (event) => {
      if (event.target === this.dailyOverlay) this.closeDailyChallenge();
    });

    this.mainMenu.querySelector('#btn-open-levels')!.addEventListener('click', () => {
      this.activeWorldTab = resolveQuickPlayTarget(this.cb.getSave()).world;
      this.cb.onEnterScreen('LEVELS');
    });

    this.mainMenu.querySelector('#btn-open-shop')!.addEventListener('click', () => {
      this.disarmResetConfirm();
      this.previewedSkin = this.cb.getSave().equippedSkin;
      this.cb.onEnterScreen('SHOP');
    });

    this.mainMenu.querySelector('#btn-menu-mild')!.addEventListener('click', () => {
      this.cb.onToggleMild();
    });

    this.mainMenu.querySelector('#btn-menu-mute')!.addEventListener('click', () => {
      this.cb.onToggleMute();
    });

    this.mainMenu.querySelector('#btn-menu-quality')!.addEventListener('click', () => {
      this.cb.onToggleQuality();
    });

    this.mainMenu.querySelector('#btn-menu-settings')!.addEventListener('click', () => {
      this.openSettings('MENU');
    });

    const archiveButton = this.mainMenu.querySelector<HTMLButtonElement>('#btn-open-archive')!;
    archiveButton.addEventListener('click', () => this.archive.open(archiveButton));

    const desktopBox = this.mainMenu.querySelector('#desktop-actions')!;
    if (window.desktopApp?.isElectron) {
      desktopBox.classList.remove('hidden');
      this.mainMenu.querySelector('#btn-fullscreen')!.addEventListener('click', () => {
        void window.desktopApp?.toggleFullscreen();
      });
      this.mainMenu.querySelector('#btn-quit')!.addEventListener('click', () => {
        window.desktopApp?.quit();
      });
    }

    this.pauseOverlay.querySelector('#btn-pause-resume')!.addEventListener('click', () => this.cb.onResume());
    this.pauseOverlay.querySelector('#btn-pause-restart')!.addEventListener('click', () => this.runWhenReady(() => this.cb.onRestart()));
    this.pauseOverlay.querySelector('#btn-pause-settings')!.addEventListener('click', () => this.openSettings('PAUSED'));
    this.pauseOverlay.querySelector('#btn-pause-mild')!.addEventListener('click', () => this.cb.onToggleMild());
    this.pauseOverlay.querySelector('#btn-pause-quality')!.addEventListener('click', () => this.cb.onToggleQuality());
    this.pauseOverlay.querySelector('#btn-pause-menu')!.addEventListener('click', () => this.cb.onEnterScreen('MENU'));

    // Settings Modal interactions
    this.settingsOverlay.querySelector('#btn-settings-close')!.addEventListener('click', () => {
      this.closeSettings();
    });
    this.settingsOverlay.addEventListener('click', (ev) => {
      if (ev.target === this.settingsOverlay) {
        this.closeSettings();
      }
    });

    const handleBgmSlide = () => {
      const val = Math.max(0, Math.min(100, Number(this.bgmSlider.value) || 0));
      this.commitPreferences({ bgmVolume: val / 100 });
    };
    const handleSfxSlide = () => {
      const val = Math.max(0, Math.min(100, Number(this.sfxSlider.value) || 0));
      this.commitPreferences({ sfxVolume: val / 100 });
    };
    this.bgmSlider.addEventListener('input', handleBgmSlide);
    this.bgmSlider.addEventListener('change', handleBgmSlide);
    this.sfxSlider.addEventListener('input', handleSfxSlide);
    this.sfxSlider.addEventListener('change', () => {
      handleSfxSlide();
      this.cb.onPreviewSfx?.();
    });

    this.setMuteBtn.addEventListener('click', () => {
      this.cb.onToggleMute();
    });
    this.setShakeBtn.addEventListener('click', () => {
      const cur = sanitizeUserPreferences(this.cb.getSave().preferences, DEFAULT_USER_PREFERENCES);
      const next = this.commitPreferences({ cameraShake: !cur.cameraShake });
      this.cb.onToast(next.cameraShake ? '💥 已开启镜头震动反馈' : '🔕 已关闭镜头震动反馈', 'cyan');
    });
    this.setCountdownBtn.addEventListener('click', () => {
      const cur = sanitizeUserPreferences(this.cb.getSave().preferences, DEFAULT_USER_PREFERENCES);
      const next = this.commitPreferences({ startCountdown: !cur.startCountdown });
      this.cb.onToast(next.startCountdown ? '⏱️ 已开启开局倒计时缓冲' : '⚡ 已切换为无倒计时直接起跑', 'cyan');
    });
    this.setFpsBtn.addEventListener('click', () => {
      const cur = sanitizeUserPreferences(this.cb.getSave().preferences, DEFAULT_USER_PREFERENCES);
      const next = this.commitPreferences({ showFps: !cur.showFps });
      this.cb.onToast(next.showFps ? '📊 已开启实时帧率显示' : '📊 已隐藏帧率保持视野纯净', 'cyan');
    });
    this.setQualityBtn.addEventListener('click', () => {
      this.cb.onToggleQuality();
    });
    this.setMildBtn.addEventListener('click', () => {
      this.cb.onToggleMild();
    });

    this.touchModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn.dataset.touchMode as TouchControlsMode) || 'auto';
        this.commitPreferences({ touchControls: mode });
        const label = mode === 'on' ? '始终显示' : mode === 'off' ? '已关闭' : '自动识别';
        this.cb.onToast(`🎮 虚拟触控按键：${label}`, 'cyan');
      });
    });

    this.settingsOverlay.querySelector('#btn-settings-defaults')!.addEventListener('click', () => {
      this.commitPreferences({ ...DEFAULT_USER_PREFERENCES });
      this.cb.onToast('↺ 已恢复默认偏好设置', 'cyan');
    });

    window.addEventListener('keydown', this.handleMenuKeyDown, true);
    window.addEventListener('pageshow', this.handleDailyCalendarChange);
    window.addEventListener('focus', this.handleDailyCalendarChange);
    document.addEventListener('visibilitychange', this.handleDailyCalendarChange);
  }

  private handleMenuKeyDown = (ev: KeyboardEvent): void => {
    const modalRoot = this.getModalRoot();
    if (modalRoot) {
      handleModalKeyDown(ev, modalRoot);
      if (ev.code === 'Tab') return;
    }
    if (this.archive.isOpen) {
      if (ev.code === 'Escape') { ev.preventDefault(); this.archive.close(); }
      return;
    }
    if (this.dailyDescriptor) {
      if (ev.code === 'Escape') { ev.preventDefault(); this.closeDailyChallenge(); }
      return;
    }
    if (this.settingsOpen) {
      if (ev.code === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        this.closeSettings();
        return;
      }
      if ((ev.code === 'KeyP' || ev.code === 'KeyR') && this.currentScreen === 'PAUSED') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
      }
      return;
    }

    if (this.currentScreen === 'LEVELS') {
      if (ev.code === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        this.cb.onEnterScreen('MENU');
        return;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl?.classList.contains('world-tab') && (ev.code === 'ArrowLeft' || ev.code === 'ArrowRight')) {
        ev.preventDefault();
        const worlds: WorldId[] = ['manor', 'caves', 'stakes', 'trials'];
        const curIdx = worlds.indexOf(this.activeWorldTab);
        const delta = ev.code === 'ArrowRight' ? 1 : -1;
        this.activeWorldTab = worlds[(curIdx + delta + worlds.length) % worlds.length];
        this.renderLevelsPanel(this.cb.getSave(), true);
      }
    } else if (this.currentScreen === 'SHOP') {
      if (ev.code === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        this.leaveShopToMenu();
        return;
      }
      if (ev.code === 'KeyF' && !ev.repeat) {
        this.cb.onFlipShopAvatar();
        return;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl?.classList.contains('shop-tab') && (ev.code === 'ArrowLeft' || ev.code === 'ArrowRight')) {
        ev.preventDefault();
        this.disarmResetConfirm();
        const tabs = SHOP_TABS;
        const curIdx = tabs.indexOf(this.activeShopTab);
        const delta = ev.code === 'ArrowRight' ? 1 : -1;
        this.activeShopTab = tabs[(curIdx + delta + tabs.length) % tabs.length];
        if (this.activeShopTab !== 'skins') {
          this.restoreEquippedPreview();
        }
        this.renderShopPanel(this.cb.getSave(), true);
      }
    } else if (
      (this.currentScreen === 'DEAD' || this.currentScreen === 'VICTORY') &&
      !this.resultOverlay.classList.contains('hidden')
    ) {
      if (!ev.repeat && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.code === 'KeyR') {
        this.runWhenReady(() => this.cb.onRestart());
      } else if (ev.code === 'Escape') {
        ev.preventDefault();
        this.cb.onEnterScreen('MENU');
      }
    } else if (this.currentScreen === 'PAUSED' && !ev.repeat && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      if (ev.code === 'Escape' || ev.code === 'KeyP') { ev.preventDefault(); this.cb.onResume(); }
      else if (ev.code === 'KeyR') this.runWhenReady(() => this.cb.onRestart());
      else if (ev.code === 'KeyG') this.cb.onToggleMild();
    }
  };

  dispose(): void {
    this.archive.close(false);
    this.disarmResetConfirm();
    window.removeEventListener('keydown', this.handleMenuKeyDown, true);
    window.removeEventListener('pageshow', this.handleDailyCalendarChange);
    window.removeEventListener('focus', this.handleDailyCalendarChange);
    document.removeEventListener('visibilitychange', this.handleDailyCalendarChange);
    if (this.dailyRefreshTimer !== null) clearTimeout(this.dailyRefreshTimer);
    this.dailyRefreshTimer = null;
  }

  private disarmResetConfirm(): void {
    this.resetConfirmArmed = false;
    if (this.resetConfirmTimer !== null) {
      clearTimeout(this.resetConfirmTimer);
      this.resetConfirmTimer = null;
    }
  }

  private restoreEquippedPreview(): void {
    const eq = this.cb.getSave().equippedSkin;
    if (this.previewedSkin !== eq) {
      this.previewedSkin = eq;
      this.cb.onPreviewSkin(eq);
    }
  }

  private leaveShopToMenu(): void {
    this.disarmResetConfirm();
    this.restoreEquippedPreview();
    this.cb.onEnterScreen('MENU');
  }

  setScreen(screen: AppScreenState): void {
    this.archive.close(false);
    this.closeDailyChallenge(false);
    const prevScreen = this.currentScreen;
    if ((screen === 'LEVELS' || screen === 'SHOP' || screen === 'PAUSED') && prevScreen !== screen) {
      this.screenReturnFocus = document.activeElement as HTMLElement | null;
    }
    this.currentScreen = screen;
    if (this.settingsOpen) {
      this.settingsOpen = false;
      this.settingsOverlay.classList.add('hidden');
    }
    if (prevScreen === 'SHOP' && screen !== 'SHOP') {
      this.disarmResetConfirm();
    }
    this.mainMenu.classList.toggle('hidden', screen !== 'MENU');
    this.levelsOverlay.classList.toggle('hidden', screen !== 'LEVELS');
    this.shopOverlay.classList.toggle('hidden', screen !== 'SHOP');
    this.pauseOverlay.classList.toggle('hidden', screen !== 'PAUSED');
    if (screen !== 'DEAD' && screen !== 'VICTORY') {
      this.resultOverlay.classList.add('hidden');
    }
    this.hud.setVisible(screen === 'PLAYING' || screen === 'PAUSED' || screen === 'DEAD');
    this.refreshAll();

    if (screen === 'PAUSED') {
      const snap = this.cb.getSnapshot?.();
      const keyboard = !snap?.inputSource || snap.inputSource === 'keyboard';
      this.pauseOverlay.querySelector('#pause-input-hint')!.textContent = snap?.inputHint ?? '';
      this.pauseOverlay.querySelector('#btn-pause-resume')!.textContent = `▶ 继续狂奔${keyboard ? ' (Esc / P)' : snap?.inputSource === 'gamepad' ? ' (Start)' : ''}`;
      this.pauseOverlay.querySelector('#btn-pause-restart')!.textContent = `🔄 原路线重试${keyboard ? ' (R)' : ''}`;
      this.pauseOverlay.querySelector('#btn-pause-mild')!.textContent = `${this.cb.getSave().mildMode ? '🧸 当前：温和模式' : '💀 当前：卡通暗黑'}${keyboard ? ' (G)' : ''}`;
      this.pauseOverlay.querySelector('#pause-rules')!.innerHTML = snap?.dailyDate
        ? `<strong>每日挑战 · ${snap.dailyDate ?? ''}</strong><p>600 m 固定路线，越过 612.4 m 终点完成。统一基础二段跳，其他升级不生效；随身道具与自动图腾禁用。统一倒计时，不消耗库存。</p><p>当日首次完成 +100 骷髅币；局内收集仅计成绩。重试保留开局日期与路线，普通进度不变。</p>`
        : snap?.practice ? '<strong>操作训练</strong><p>安全练习，不消耗道具，不计正式成绩。</p>'
        : '<strong>冒险冲星规则</strong><p>通过终点获得 1★；金币收集率达到 35% 再 +1★；达到 62% 或全程零绊倒，再 +1★。零绊倒本身不能跳过 35% 收集要求。三星通关另获 50 骷髅币。</p><p>无尽模式以最远距离记录成绩，不使用星级评价。</p>';
      requestAnimationFrame(() => (this.pauseOverlay.querySelector('#btn-pause-resume') as HTMLElement | null)?.focus());
    } else if (screen === 'LEVELS') {
      requestAnimationFrame(() => (this.levelsOverlay.querySelector('.stage-card.recommended, .world-tab.active') as HTMLElement | null)?.focus());
    } else if (screen === 'SHOP') {
      requestAnimationFrame(() => (this.shopOverlay.querySelector('.shop-tab.active') as HTMLElement | null)?.focus());
    } else if (screen === 'MENU') {
      restoreModalFocus(this.screenReturnFocus, this.mainMenu.querySelector<HTMLElement>('#btn-quick-play'));
      this.screenReturnFocus = null;
    } else if (screen === 'PLAYING') {
      // Gameplay keys must originate from the canvas, not a native UI button.
      const canvas = document.querySelector<HTMLCanvasElement>('canvas');
      if (canvas) {
        canvas.tabIndex = -1;
        canvas.focus({ preventScroll: true });
      } else {
        (document.activeElement as HTMLElement | null)?.blur();
      }
      this.screenReturnFocus = null;
    }
  }

  refreshAll(): void {
    const save = this.cb.getSave();
    this.refreshDailyEntry();
    const archive = sanitizeRunArchive(save.runArchive);
    this.mainMenu.querySelector('#menu-archive-progress')!.textContent = `${archive.unlockedAchievements.length} / ${RUN_ACHIEVEMENTS.length} 解锁`;
    if (this.archive.isOpen) this.archive.refresh();
    const skinMeta = SKIN_CATALOG.find((s) => s.id === save.equippedSkin) ?? SKIN_CATALOG[0];

    this.mainMenu.querySelector('#menu-wallet')!.textContent = `${save.skullies}`;
    this.mainMenu.querySelector('#menu-skin-name')!.textContent = skinMeta.name;

    const totalStars = Object.values(save.adventureStars).reduce((acc, s) => acc + Math.max(0, Math.min(3, s || 0)), 0);
    const maxStars = ADVENTURE_LEVELS.length * 3;
    const totalSkills = Object.values(save.skills).reduce((acc, lv) => acc + Math.max(0, lv || 0), 0);
    const bestEndlessAll = Math.max(
      save.bestEndlessDistance.manor ?? 0,
      save.bestEndlessDistance.caves ?? 0,
      save.bestEndlessDistance.stakes ?? 0,
      save.bestEndlessDistance.trials ?? 0
    );
    const starsEl = this.mainMenu.querySelector('#menu-stars-total');
    if (starsEl) starsEl.textContent = `${totalStars} / ${maxStars}`;
    const skillsEl = this.mainMenu.querySelector('#menu-skills-total');
    if (skillsEl) skillsEl.textContent = `${totalSkills} / 15`;
    const endlessEl = this.mainMenu.querySelector('#menu-endless-best');
    if (endlessEl) endlessEl.textContent = `${bestEndlessAll} m`;

    const qpTarget = resolveQuickPlayTarget(save);
    const qpWorldName = WORLD_META[qpTarget.world].name;
    const qpBtn = this.mainMenu.querySelector('#btn-quick-play');
    if (qpBtn) {
      qpBtn.textContent =
        qpTarget.mode === 'endless'
          ? `🔥 极速开跑（${qpWorldName} · 无尽模式）`
          : `🔥 继续冒险（${qpWorldName} · 第 ${qpTarget.stage} 关）`;
    }
    const qeBtn = this.mainMenu.querySelector('#btn-quick-endless');
    if (qeBtn) {
      qeBtn.textContent = `♾️ 无尽（${qpWorldName}）`;
    }
    const bag = sanitizeConsumables(save.consumables);
    const bagEl = this.mainMenu.querySelector('#menu-bag-strip');
    if (bagEl) {
      bagEl.innerHTML = `🎒 破关携带：<strong>💖×${bag.revive_totem}</strong> · <strong>⏳×${bag.chrono_charm}</strong> · <strong>🚀×${bag.rocket_start}</strong>`;
    }
    const canUpgradeOrBuy = this.hasAffordableShopOption(save);
    const shopBadge = this.mainMenu.querySelector('#menu-shop-badge');
    if (shopBadge) {
      shopBadge.classList.toggle('hidden', !canUpgradeOrBuy);
    }

    const mildBtn = this.mainMenu.querySelector('#btn-menu-mild')!;
    mildBtn.textContent = save.mildMode
      ? '🧸 温和模式（点此切暗黑）'
      : '💀 暗黑模式（点此切温和）';
    mildBtn.setAttribute('aria-pressed', String(save.mildMode));

    const muteBtn = this.mainMenu.querySelector('#btn-menu-mute')!;
    muteBtn.textContent = save.muted ? '🔇 已静音' : '🔊 音效与配乐开启';
    muteBtn.setAttribute('aria-pressed', String(!save.muted));

    const isHighQ = (save.graphicsQuality ?? 'high') === 'high';
    const qualBtn = this.mainMenu.querySelector('#btn-menu-quality')!;
    qualBtn.textContent = isHighQ ? '✨ 画质：高' : '⚡ 画质：流畅';
    qualBtn.setAttribute('aria-pressed', String(isHighQ));

    const pauseMild = this.pauseOverlay.querySelector('#btn-pause-mild');
    if (pauseMild) {
      const keyboard = this.usesKeyboardHints();
      pauseMild.textContent = `${save.mildMode ? '🧸 当前：温和模式' : '💀 当前：卡通暗黑'}${keyboard ? ' (G)' : ''}`;
    }
    const pauseQual = this.pauseOverlay.querySelector('#btn-pause-quality');
    if (pauseQual) {
      pauseQual.textContent = isHighQ ? '✨ 当前画质：高（阴影与全粒子）' : '⚡ 当前画质：流畅（高帧率优先）';
    }

    const prefs = sanitizeUserPreferences(save.preferences, DEFAULT_USER_PREFERENCES);
    this.hud.setTouchControlsMode(prefs.touchControls);
    if (this.settingsOpen) {
      this.syncSettingsControls(save);
    }

    // Only rebuild modal DOM when their screen is visible (prevents mid-run DOM churn when pressing G/M!)
    if (this.currentScreen === 'LEVELS') {
      this.renderLevelsPanel(save);
    }
    if (this.currentScreen === 'SHOP') {
      this.renderShopPanel(save);
    }
    this.syncRunStartButtons();
  }

  private renderLevelsPanel(save: SaveData, focusActiveTab = false): void {
    const worlds: WorldId[] = ['manor', 'caves', 'stakes', 'trials'];
    const curMeta = WORLD_META[this.activeWorldTab];
    const levels = getLevelsForWorld(this.activeWorldTab);
    const totalStages = getWorldStageCount(this.activeWorldTab);
    const maxWorldStars = totalStages * 3;
    const unlockedStage = save.unlockedStageByWorld[this.activeWorldTab] ?? 1;
    const bestEndless = save.bestEndlessDistance[this.activeWorldTab] ?? 0;
    const sceneryOptions = [
      {
        id: 'original' as SceneryId,
        name: '经典场景',
        description: `${curMeta.name}的原始风貌`,
        accent: curMeta.accent,
      },
      ...SCENERY_CATALOG.filter((scenery) => scenery.world === this.activeWorldTab),
    ];
    const preferredScenery = this.cb.getSelectedScenery?.(this.activeWorldTab) ?? this.scenerySelections[this.activeWorldTab];
    const selectedSceneryId = getSceneryForWorld(this.activeWorldTab, preferredScenery)?.id ?? 'original';
    const selectedScenery = sceneryOptions.find((scenery) => scenery.id === selectedSceneryId)!;

    const getWorldStars = (w: WorldId): number =>
      getLevelsForWorld(w).reduce((sum, l) => sum + (save.adventureStars[l.id] ?? 0), 0);

    const curWorldStars = getWorldStars(this.activeWorldTab);
    const curClearedCount =
      this.activeWorldTab === 'trials'
        ? levels.filter((l) => (save.adventureStars[l.id] ?? 0) > 0).length
        : Math.min(totalStages, Math.max(0, unlockedStage - 1));
    const recommendedStage =
      levels.find((l) => l.stage <= unlockedStage && (save.adventureStars[l.id] ?? 0) === 0)?.stage ??
      Math.min(totalStages, unlockedStage);

    this.levelsOverlay.innerHTML = `
      <div class="modal-card wide-card">
        <div class="modal-header">
          <div>
            <h2>🏰 选择世界与游戏模式</h2>
            <p class="modal-sub">四大主题世界 · ${ADVENTURE_LEVELS.length} 关冒险闯关（含 ${getWorldStageCount('trials')} 场机关试炼）+ 无限加速的无尽生存（Esc 返回）</p>
          </div>
          <button type="button" class="btn-ghost" id="btn-levels-back">← 返回主菜单</button>
        </div>
        <p class="track-load-status" data-track-status role="status">正在准备赛道，可先查看关卡与商店……</p>

        <div class="world-tabs" role="tablist" aria-label="选择主题世界">
          ${worlds
            .map((w) => {
              const wCount = getWorldStageCount(w);
              const wStars = getWorldStars(w);
              const wUnlocked = Math.min(wCount, save.unlockedStageByWorld[w] ?? 1);
              const active = w === this.activeWorldTab;
              return `
              <button type="button" role="tab" aria-selected="${active}" class="world-tab ${active ? 'active' : ''}" data-world="${w}" style="--world-accent: ${WORLD_META[w].accent}">
                <span class="wt-title">${WORLD_ICONS[w]} ${WORLD_META[w].name}</span>
                <span class="wt-sub">${WORLD_META[w].enName}</span>
                <span class="wt-progress">已解锁 ${wUnlocked}/${wCount} 关 · ★ ${wStars}/${wCount * 3}</span>
              </button>
            `;
            })
            .join('')}
        </div>

        <div class="world-banner" style="border-color: ${curMeta.accent}">
          <div>
            <h3>${WORLD_ICONS[this.activeWorldTab]} ${curMeta.name} <small>${curMeta.enName}</small></h3>
            <p>${curMeta.desc}</p>
            <div class="world-banner-stats">
              <span>${this.activeWorldTab === 'trials' ? '通关星数收集' : '通关进度'}：<b>${curClearedCount}/${totalStages}</b></span>
              <span>本世界星数：<b>★ ${curWorldStars}/${maxWorldStars}</b></span>
              <span>无尽最高：<b>${bestEndless} m</b></span>
            </div>
          </div>
          <button type="button" class="btn-primary" id="btn-start-endless" data-run-start>
            ♾️ 开始无尽模式
          </button>
        </div>

        <section class="scenery-selector" aria-labelledby="scenery-heading">
          <div class="scenery-heading-row">
            <h4 id="scenery-heading">场景风貌</h4>
            <label class="scenery-detail"><input type="checkbox" id="reduce-scenery" ${save.reducedScenery ? 'checked' : ''} />精简布景 <span>隐藏路旁摆件与飘散粒子</span></label>
          </div>
          <div class="scenery-options" role="group" aria-label="选择场景风貌">
            ${sceneryOptions.map((scenery) => `
              <button type="button" class="scenery-card" data-scenery="${scenery.id}" aria-pressed="${scenery.id === selectedSceneryId}" style="--scenery-accent: ${scenery.accent}">
                <img alt="" class="scenery-preview" src="./scenery/${scenery.id === 'original' ? this.activeWorldTab : scenery.id}.webp" />
                <span class="scenery-card-copy">
                  <span class="scenery-card-title">${scenery.name}<span class="scenery-selected-mark" aria-hidden="true">✓ 已选</span></span>
                  <span class="scenery-card-description">${scenery.description}</span>
                </span>
              </button>
            `).join('')}
          </div>
          <p class="scenery-status" role="status" aria-live="polite">已选择${selectedScenery.name} · 适用于本世界冒险与无尽</p>
        </section>

        <div class="stage-grid">
          ${levels
            .map((lvl) => {
              const unlocked = lvl.stage <= unlockedStage;
              const stars = save.adventureStars[lvl.id] ?? 0;
              const isRec = unlocked && lvl.stage === recommendedStage;
              const roofTag =
                lvl.roofMode === 'open' ? '🌌 露天无顶' : lvl.roofMode === 'mixed' ? '🏛️ 露天+高穹顶' : '🏰 高穹顶';
              return `
                <button type="button" class="stage-card ${unlocked ? '' : 'locked'} ${isRec ? 'recommended' : ''}" data-stage="${lvl.stage}" data-run-start data-run-locked="${!unlocked}" ${unlocked ? '' : 'disabled'}>
                  <div class="stage-top">
                    <span class="stage-num">第 ${lvl.stage} 关 · ${roofTag}</span>
                    <span class="stage-stars">${stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : unlocked ? '☆☆☆' : '🔒'}</span>
                  </div>
                  <div class="stage-name-row">
                    <span class="stage-name">${lvl.name}</span>
                    ${isRec ? '<span class="stage-badge-rec">当前推荐</span>' : ''}
                  </div>
                  <div class="stage-desc">${lvl.subtitle}</div>
                  <div class="stage-meta">
                    <span>📏 ${lvl.lengthMeters}m · ⚡ ${lvl.baseSpeed.toFixed(1)}~${lvl.maxSpeed.toFixed(1)}m/s</span>
                    <span>🏆 +${lvl.rewardClear}💀</span>
                  </div>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    this.levelsOverlay.querySelector('#btn-levels-back')!.addEventListener('click', () => {
      this.cb.onEnterScreen('MENU');
    });
    this.levelsOverlay.querySelector('#btn-start-endless')!.addEventListener('click', () => {
      this.runWhenReady(() => this.cb.onStartRun('endless', this.activeWorldTab, 1));
    });
    this.levelsOverlay.querySelectorAll<HTMLButtonElement>('.world-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeWorldTab = btn.dataset.world as WorldId;
        this.renderLevelsPanel(this.cb.getSave(), true);
      });
    });
    this.levelsOverlay.querySelector<HTMLInputElement>('#reduce-scenery')!.addEventListener('change', (event) => {
      save.reducedScenery = (event.currentTarget as HTMLInputElement).checked;
      persistSaveData(save);
    });
    this.levelsOverlay.querySelectorAll<HTMLButtonElement>('[data-scenery]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.scenery as SceneryId;
        const scenery = sceneryOptions.find((option) => option.id === id);
        if (!scenery) return;
        this.scenerySelections[this.activeWorldTab] = id;
        this.cb.onSelectScenery?.(this.activeWorldTab, id);
        // Update in place so selecting a view preserves scroll position and keyboard focus.
        this.levelsOverlay.querySelectorAll<HTMLButtonElement>('[data-scenery]').forEach((option) => {
          option.setAttribute('aria-pressed', String(option.dataset.scenery === id));
        });
        const status = this.levelsOverlay.querySelector('.scenery-status');
        if (status) status.textContent = `已选择${scenery.name} · 适用于本世界冒险与无尽`;
      });
    });
    this.levelsOverlay.querySelectorAll<HTMLButtonElement>('.stage-card:not(.locked)').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stage = Number(btn.dataset.stage || '1');
        this.runWhenReady(() => this.cb.onStartRun('adventure', this.activeWorldTab, stage));
      });
    });

    this.syncRunStartButtons();
    if (focusActiveTab) {
      (this.levelsOverlay.querySelector('.world-tab.active') as HTMLElement | null)?.focus();
    }
  }

  private renderShopPanel(save: SaveData, focusActiveTab = false): void {
    const equippedMeta = SKIN_CATALOG.find((s) => s.id === save.equippedSkin) ?? SKIN_CATALOG[0];
    const previewMeta = SKIN_CATALOG.find((s) => s.id === this.previewedSkin) ?? equippedMeta;

    this.shopOverlay.innerHTML = `
      <div class="shop-stage-controls">
        <button type="button" class="btn-stage-flip" id="btn-shop-flip" title="快捷键 F">↻ 转身 (F)</button>
        <span class="stage-drag-hint">拖动旋转 · <strong>${previewMeta.name}</strong></span>
      </div>
      <div class="shop-drawer">
        <div class="modal-header">
          <div>
            <h2>🛒 死神黑市商店</h2>
            <p class="modal-sub">骷髅币余额 <strong>💀 ${save.skullies}</strong></p>
          </div>
          <button type="button" class="btn-ghost" id="btn-shop-back">← 返回 (Esc)</button>
        </div>

        <div class="shop-tabs" role="tablist" aria-label="商店分类">
          ${SHOP_TABS.map((tab) => {
            const labels = { skills: '跑酷技能', items: '闯关道具', skins: '角色皮肤', guide: '拾取图鉴' };
            const counts = { skills: SKILL_CATALOG.length, items: CONSUMABLE_CATALOG.length, skins: SKIN_CATALOG.length, guide: PICKUPS.length };
            const active = this.activeShopTab === tab;
            return `<button type="button" role="tab" aria-selected="${active}" class="shop-tab ${active ? 'active' : ''}" data-tab="${tab}">${labels[tab]} <small>${counts[tab]}</small></button>`;
          }).join('')}
        </div>

        <div class="shop-list" id="shop-list">
          ${
            this.activeShopTab === 'skills'
              ? SKILL_CATALOG.map((sk) => {
                  const lv = save.skills[sk.id];
                  const nextCost = getSkillNextCost(save, sk.id);
                  const canAfford = nextCost !== null && save.skullies >= nextCost;
                  const notes = SKILL_TIER_NOTES[sk.id];
                  const curEffect = notes[Math.min(3, Math.max(0, lv))];
                  const nextEffect = lv < 3 ? notes[lv + 1] : null;
                  return `
                    <div class="shop-item">
                      <div class="shop-icon">${sk.icon}</div>
                      <div class="shop-info">
                        <div class="shop-title">${sk.name} <span class="lv-tag ${lv >= 3 ? 'on' : ''}">Lv.${lv} / 3</span></div>
                        <div class="shop-desc">${sk.desc}</div>
                        <div class="shop-tier-line">
                          <span class="tier-cur">当前：${curEffect}</span>
                          ${nextEffect ? `<span class="tier-next">→ 下级：${nextEffect}</span>` : '<span class="tier-max">★ 已达最高强化</span>'}
                        </div>
                        <div class="lv-bars">${[1, 2, 3].map((i) => `<span class="lv-pip ${i <= lv ? 'on' : ''}"></span>`).join('')}</div>
                      </div>
                      <button type="button" class="btn-buy ${nextCost === null ? 'maxed' : canAfford ? '' : 'cant'}" data-skill="${sk.id}" ${nextCost === null ? 'disabled' : ''}>
                        ${nextCost === null ? '已满级' : `💀 ${nextCost}`}
                      </button>
                    </div>
                  `;
                }).join('')
              : this.activeShopTab === 'items'
              ? (() => {
                  const bag = sanitizeConsumables(save.consumables);
                  return CONSUMABLE_CATALOG.map((it) => {
                    const count = bag[it.id];
                    const maxed = count >= CONSUMABLE_MAX_STACK;
                    const canAfford = !maxed && save.skullies >= it.cost;
                    return `
                      <div class="shop-item">
                        <div class="shop-icon">${it.icon}</div>
                        <div class="shop-info">
                          <div class="shop-title">
                            ${it.name}
                            <span class="item-hotkey-tag">${it.hotkey}</span>
                            <span class="lv-tag ${count > 0 ? 'on' : ''}">库存 ${count} / ${CONSUMABLE_MAX_STACK}</span>
                          </div>
                          <div class="shop-desc">${it.desc}</div>
                        </div>
                        <button type="button" class="btn-buy ${maxed ? 'maxed' : canAfford ? '' : 'cant'}" data-consumable="${it.id}" ${maxed ? 'disabled' : ''}>
                          ${maxed ? '已满仓' : `💀 ${it.cost}`}
                        </button>
                      </div>
                    `;
                  }).join('');
                })()
              : this.activeShopTab === 'guide'
              ? `<div class="pickup-guide">${PICKUPS.map((kind) => {
                  const meta = POWERUP_META[kind];
                  return `<article style="--pickup:#${meta.hex.toString(16).padStart(6, '0')}">
                    <span class="pickup-emblem">${emblemSvg(kind)}</span>
                    <div><strong>${meta.name}</strong><p>${meta.desc}</p></div>
                  </article>`;
                }).join('')}</div>`
              : SKIN_CATALOG.map((skin) => {
                  const owned = save.unlockedSkins.includes(skin.id);
                  const equipped = save.equippedSkin === skin.id;
                  const previewing = this.previewedSkin === skin.id;
                  const canAfford = save.skullies >= skin.cost;
                  return `
                    <div class="shop-item skin-item ${equipped ? 'equipped' : ''} ${previewing ? 'previewing' : ''}" data-preview-skin="${skin.id}">
                      <div class="skin-swatch" style="background: linear-gradient(135deg, #${skin.shirtHex.toString(16).padStart(6, '0')}, #${skin.accentHex.toString(16).padStart(6, '0')})"></div>
                      <div class="shop-info">
                        <div class="shop-title">
                          ${skin.name}
                          ${equipped ? '<span class="lv-tag on">已穿戴</span>' : ''}
                          <span class="lv-tag preview ${!equipped && previewing ? '' : 'hidden'}" data-preview-tag="${skin.id}">3D 预览中</span>
                        </div>
                        <div class="shop-desc">${skin.tagline}</div>
                      </div>
                      <button type="button" class="btn-buy ${equipped ? 'maxed' : owned ? 'equip' : canAfford ? '' : 'cant'}" data-skin="${skin.id}" ${equipped ? 'disabled' : ''}>
                        ${equipped ? '穿戴中' : owned ? '换装' : `💀 ${skin.cost}`}
                      </button>
                    </div>
                  `;
                }).join('')
          }
        </div>

        <div class="shop-footer">
          <span class="shop-tip">${
            this.activeShopTab === 'skins'
              ? '悬停或点击皮肤即可试穿'
              : this.activeShopTab === 'items'
              ? '破关道具可在关卡关键时刻按 1/Q、2/E 激活或自动救命'
              : this.activeShopTab === 'guide'
              ? '跑道上接触即生效，仅限当局使用'
              : '技能永久生效于冒险与无尽模式'
          }</span>
          <button type="button" class="btn-ghost btn-danger-ghost ${this.resetConfirmArmed ? 'confirm-armed' : ''}" id="btn-reset-save">
            ${this.resetConfirmArmed ? '⚠ 确认重置全部进度？(再点确认)' : '🗑 重置本地存档'}
          </button>
        </div>
      </div>
    `;

    this.shopOverlay.querySelector('#btn-shop-back')!.addEventListener('click', () => {
      this.leaveShopToMenu();
    });

    this.shopOverlay.querySelector('#btn-shop-flip')!.addEventListener('click', () => {
      this.cb.onFlipShopAvatar();
    });

    this.shopOverlay.querySelectorAll<HTMLButtonElement>('.shop-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.disarmResetConfirm();
        this.activeShopTab = btn.dataset.tab as ShopTab;
        if (this.activeShopTab !== 'skins') {
          this.restoreEquippedPreview();
        }
        this.renderShopPanel(this.cb.getSave(), true);
      });
    });

    this.shopOverlay.querySelectorAll<HTMLButtonElement>('[data-consumable]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.disarmResetConfirm();
        const id = btn.dataset.consumable as ConsumableId;
        const res = purchaseConsumable(this.cb.getSave(), id);
        if (res.ok) {
          this.cb.onSoundShop();
          this.cb.onSaveUpdated();
          this.cb.onToast(`🎒 已购入破关道具（当前库存 ${res.count}/${CONSUMABLE_MAX_STACK}）！`, 'gold');
        } else {
          this.cb.onToast(res.reason ?? '无法购买', 'red');
        }
      });
    });

    this.shopOverlay.querySelectorAll<HTMLButtonElement>('[data-skill]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.disarmResetConfirm();
        const id = btn.dataset.skill as keyof SaveData['skills'];
        const res = purchaseSkillUpgrade(this.cb.getSave(), id);
        if (res.ok) {
          this.cb.onSoundShop();
          this.cb.onSaveUpdated();
          this.cb.onToast(`✨ 技能已升至 Lv.${res.newLevel}！`, 'gold');
        } else {
          this.cb.onToast(res.reason ?? '升级失败', 'red');
        }
      });
    });

    const triggerSkinPreview = (skinId: SkinId) => {
      if (this.previewedSkin === skinId) return;
      this.previewedSkin = skinId;
      this.cb.onPreviewSkin(skinId);
      const previewText = this.shopOverlay.querySelector('.stage-drag-hint strong');
      const meta = SKIN_CATALOG.find((s) => s.id === skinId);
      if (previewText && meta) previewText.textContent = meta.name;
      this.shopOverlay.querySelectorAll<HTMLElement>('[data-preview-skin]').forEach((el) => {
        el.classList.toggle('previewing', el.dataset.previewSkin === skinId);
      });
      this.shopOverlay.querySelectorAll<HTMLElement>('[data-preview-tag]').forEach((tag) => {
        const sid = tag.dataset.previewTag;
        const isEq = sid === this.cb.getSave().equippedSkin;
        tag.classList.toggle('hidden', isEq || sid !== skinId);
      });
    };

    this.shopOverlay.querySelectorAll<HTMLElement>('[data-preview-skin]').forEach((row) => {
      const sid = row.dataset.previewSkin as SkinId;
      row.addEventListener('mouseenter', () => triggerSkinPreview(sid));
      row.addEventListener('focusin', () => triggerSkinPreview(sid));
      row.addEventListener('click', (ev) => {
        if ((ev.target as HTMLElement | null)?.closest('[data-skin]')) return;
        triggerSkinPreview(sid);
      });
    });

    this.shopOverlay.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.disarmResetConfirm();
        const id = btn.dataset.skin as SkinId;
        const res = purchaseOrEquipSkin(this.cb.getSave(), id);
        if (res.ok) {
          this.previewedSkin = id;
          this.cb.onSoundShop();
          this.cb.onSaveUpdated();
          this.cb.onToast(res.purchased ? '🎭 新皮肤解锁并已穿戴！' : '🎭 已换上该皮肤！', 'cyan');
        } else {
          this.cb.onToast(res.reason ?? '无法购买', 'red');
        }
      });
    });

    const resetBtn = this.shopOverlay.querySelector('#btn-reset-save') as HTMLButtonElement;
    resetBtn.addEventListener('click', () => {
      if (!this.resetConfirmArmed) {
        this.resetConfirmArmed = true;
        resetBtn.textContent = '⚠ 确认重置全部进度？(再点确认)';
        resetBtn.classList.add('confirm-armed');
        this.resetConfirmTimer = setTimeout(() => {
          this.disarmResetConfirm();
          const btn = this.shopOverlay.querySelector('#btn-reset-save');
          if (btn) {
            btn.textContent = '🗑 重置本地存档';
            btn.classList.remove('confirm-armed');
          }
        }, 3500);
        return;
      }
      this.disarmResetConfirm();
      const fresh = resetSaveData();
      Object.assign(this.cb.getSave(), fresh);
      this.previewedSkin = fresh.equippedSkin;
      this.activeWorldTab = 'manor';
      this.cb.onSaveUpdated();
      this.cb.onToast('存档已重置为初始状态', 'cyan');
    });

    if (focusActiveTab) {
      (this.shopOverlay.querySelector('.shop-tab.active') as HTMLElement | null)?.focus();
    }
  }

  private usesKeyboardHints(): boolean {
    const source = this.cb.getSnapshot?.().inputSource;
    return !source || source === 'keyboard';
  }

  private formatDefeatCoach(summary: RunSummary): string {
    if (summary.victory) return '';
    const mildMode = this.cb.getSave().mildMode;
    const cause = summary.deathCause ?? 'SLICED';
    const killerLabel = summary.deathByReaper
      ? '死神 Grimmy 追击收割'
      : summary.killerTrap
      ? TRAP_DISPLAY_NAME[summary.killerTrap]
      : DEATH_CAUSE_LABEL[cause][mildMode ? 'mild' : 'dark'];
    let tip = pickCounterplayTip(summary.deathCause, summary.killerTrap, summary.deathByReaper, mildMode);
    // Daily rules disable shop protection; coaching must describe actions available in this run.
    if (summary.dailyChallenge && !summary.killerTrap && !summary.deathByReaper) {
      if (cause === 'FALL') tip = '断桥前保留二段跳，贴近安全侧墙后蹬墙续跳，留足落地距离。';
      else if (!summary.deathCause) tip = '观察机关预警，提前横移，组合跳跃、滑铲与蹬墙穿过安全路线。';
    }
    const source = this.cb.getSnapshot?.().inputSource;
    if (source === 'touch' || source === 'gamepad') {
      const prefix = source === 'touch' ? '屏幕' : '手柄';
      tip = tip.replace(/W \/ Space/g, `${prefix}跳跃键`).replace(/S \/ Shift（或下划）/g, `${prefix}滑铲键`).replace(/按 S /g, `按${prefix}滑铲键`);
    }
    return `<div class="result-coach"><div class="coach-cause">⚠️ 致命原因：<strong>${killerLabel}</strong></div><div class="coach-tip">💡 应对技巧：${tip}</div></div>`;
  }

  showRunResult(summary: RunSummary): void {
    if (summary.dailyChallenge) {
      this.showDailyResult(summary);
      return;
    }
    const save = this.cb.getSave();
    const keyboard = this.usesKeyboardHints();
    const { title, subtitle } = this.hud.formatSummaryHeadline(summary, save.mildMode);
    const achievementBonus = summary.achievementBonus ?? 0;
    const nominalEarned = summary.skulliesCollected + summary.bonusSkullies + achievementBonus;
    const totalEarned = summary.walletCredit ?? nominalEarned;
    const walletCapped = totalEarned < nominalEarned;
    const unlockedAchievements = RUN_ACHIEVEMENTS.filter((achievement) => summary.newAchievements?.includes(achievement.id));
    const medals: string[] = [];
    if (summary.victory && (summary.runStumbles ?? 0) === 0) medals.push('💎 零绊倒无伤');
    if ((summary.maxCombo ?? 0) >= 5) medals.push(`🔥 最高连击 ${summary.maxCombo}`);
    if ((summary.nearMissCount ?? 0) >= 3) medals.push(`⚡ 极限擦肩 ${summary.nearMissCount}`);
    if (summary.bountyCompleted) medals.push('🎯 赏金达成');
    if ((summary.revivedCount ?? 0) > 0) medals.push('💖 不死图腾显灵');
    if (summary.isNewBest) medals.push('🏆 刷新无尽纪录');

    const worldName = WORLD_META[summary.world].name;
    const modeTag =
      summary.mode === 'endless'
        ? `${worldName} · 无尽模式`
        : `${worldName} · 第 ${summary.stage} 关`;
    const maxWorldStages = getWorldStageCount(summary.world);
    const nextBtnLabel =
      summary.stage >= maxWorldStages && summary.world === 'trials'
        ? '🏆 凯旋返回选关'
        : summary.stage >= maxWorldStages
        ? '🚀 进军下一世界'
        : '🚀 挑战下一关';

    // Coin breakdown (silver / gold / bonuses)
    const hasCoinSplit = summary.silverCoinsHit !== undefined || summary.goldCoinsHit !== undefined;
    const silverCount = Math.max(0, summary.silverCoinsHit ?? 0);
    const goldCount = Math.max(0, summary.goldCoinsHit ?? 0);
    const extraRunBonus = Math.max(0, summary.skulliesCollected - (silverCount + goldCount * 5));
    const coinBreakdownHtml = hasCoinSplit
      ? `
        <div class="result-coin-breakdown">
          <span>🪙 银币 <b>×${silverCount}</b></span>
          <span>🏅 金币 <b>×${goldCount}</b></span>
          ${extraRunBonus > 0 ? `<span>✨ 特技/加成 <b>+${extraRunBonus}💀</b></span>` : ''}
          <span>🎁 通关加成 <b>+${summary.bonusSkullies}💀</b></span>
          ${achievementBonus > 0 ? `<span>🏆 成就奖励 <b>+${achievementBonus}💀</b></span>` : ''}
        </div>
      `
      : `
        <div class="result-coin-breakdown">
          <span>🪙 局内收集 <b>+${summary.skulliesCollected}💀</b></span>
          <span>🎁 过关加成 <b>+${summary.bonusSkullies}💀</b></span>
          ${achievementBonus > 0 ? `<span>🏆 成就奖励 <b>+${achievementBonus}💀</b></span>` : ''}
        </div>
      `;

    // Defeat counterplay coaching OR Victory next-star guidance
    let coachBlockHtml = '';
    if (!summary.victory) {
      coachBlockHtml = this.formatDefeatCoach(summary);
    } else if (summary.mode === 'adventure') {
      let starHint = '🌟 完美 3★ 通关！已额外获得 +50💀 三星赏金！';
      let isMaxStar = true;
      if (summary.starsEarned < 3) {
        isMaxStar = false;
        if (summary.starsEarned <= 1) {
          starHint = '⭐ 冲星提示：多收集金币（达 35% 收集率）或保住零失误可冲 2★，双达标稳拿 3★（+50💀）';
        } else if ((summary.runStumbles ?? 0) === 0) {
          starHint = '⭐ 冲 3★ 提示：本局已保住零失误！再多收集金币（达 35% 收集率）即可稳拿 3★（额外 +50💀）';
        } else {
          starHint = '⭐ 冲 3★ 提示：保住零绊倒失误，或收集 ≥62% 关卡金币即可冲 3★（额外 +50💀）';
        }
      }
      coachBlockHtml = `<div class="result-star-hint ${isMaxStar ? 'max' : ''}">${starHint}</div>`;
    }

    let endlessCompareHtml = '';
    if (summary.mode === 'endless' && typeof summary.previousBestEndless === 'number') {
      if (summary.isNewBest) {
        const gain = Math.max(0, summary.distance - summary.previousBestEndless);
        endlessCompareHtml = `<div class="result-endless-compare best">🏆 超越原纪录 ${summary.previousBestEndless} m（+${gain} m）！</div>`;
      } else if (summary.previousBestEndless > 0) {
        const gap = Math.max(0, summary.previousBestEndless - summary.distance);
        endlessCompareHtml = `<div class="result-endless-compare">📏 个人纪录 ${summary.previousBestEndless} m（还差 ${gap} m 破纪录）</div>`;
      }
    } else if (!summary.victory && summary.mode === 'adventure') {
      const advLvl = getAdventureLevel(summary.world, summary.stage);
      if (advLvl && advLvl.lengthMeters > 0) {
        const finishDistance = getAdventureFinishDistance(advLvl.lengthMeters);
        const pct = Math.min(99, Math.max(1, Math.round((summary.distance / finishDistance) * 100)));
        const remain = Math.max(1, Math.ceil(finishDistance - summary.distance));
        const almost = pct >= 70;
        endlessCompareHtml = `<div class="result-endless-compare ${almost ? 'best' : ''}">${
          almost
            ? `🔥 就差一步！距离终点传送门仅差 ${remain} m（已完成 ${pct}%）`
            : `📏 本关进度 ${pct}%（距终点还有 ${remain} m）`
        }</div>`;
      }
    }
    const shopReadyText = !summary.victory && this.hasAffordableShopOption(save) ? '（可升级 / 补给道具!）' : '';

    this.resultOverlay.classList.remove('hidden');
    this.resultOverlay.innerHTML = `
      <div class="modal-card result-card ${summary.victory ? 'victory' : 'defeat'}">
        <div class="result-badge">${summary.victory ? `STAGE CLEAR · ${modeTag}` : `WASTED · ${modeTag} · 原路线重试${keyboard ? ' [R / Enter]' : ''}`}</div>
        <h2 class="result-title">${title}</h2>
        <p class="result-quote">${subtitle}</p>
        ${medals.length > 0 ? `<div class="result-medals">${medals.map((m) => `<span class="medal-pill">${m}</span>`).join('')}</div>` : ''}

        <div class="result-stats result-stats-4">
          <div class="stat-box">
            <span>奔跑距离</span>
            <strong>${summary.distance} m ${summary.isNewBest ? '<em class="new-tag">新纪录!</em>' : ''}</strong>
          </div>
          <div class="stat-box">
            <span>${walletCapped ? '实际入账' : '本局收获'}</span>
            <strong>💀 +${totalEarned}</strong>
          </div>
          <div class="stat-box">
            <span>特技 / 擦肩</span>
            <strong>${summary.maxCombo ?? 0}🔥 · ${summary.nearMissCount ?? 0}⚡</strong>
          </div>
          <div class="stat-box">
            <span>总骷髅币</span>
            <strong>💀 ${save.skullies}</strong>
          </div>
        </div>
        ${coinBreakdownHtml}
        ${walletCapped ? `<div class="result-collection">骷髅币已达 9,999,999 上限，本局实际存入 ${totalEarned}💀。</div>` : ''}
        ${summary.mode === 'adventure' && summary.coinsAvailable !== undefined ? `<div class="result-collection">🪙 关卡收集 ${silverCount + goldCount} / ${summary.coinsAvailable} 枚（${summary.coinsAvailable > 0 ? Math.min(100, Math.floor((silverCount + goldCount) / summary.coinsAvailable * 100)) : 100}%）<span>35% 增一星 · 62% 或零绊倒再增一星</span></div>` : ''}
        ${unlockedAchievements.length > 0 ? `<div class="result-achievement-unlocks" role="status"><strong>🏆 新成就达成 · 奖励已结算</strong><div>${unlockedAchievements.map((achievement) => `<span>${achievement.icon} ${achievement.title} <b>+${achievement.reward}💀</b></span>`).join('')}</div></div>` : ''}
        ${endlessCompareHtml}
        ${coachBlockHtml}
        ${
          summary.bountyLabel
            ? `<div class="result-bounty ${summary.bountyCompleted ? 'done' : ''}">${summary.bountyLabel}</div>`
            : ''
        }

        <div class="result-actions">
          ${
            summary.victory
              ? `<button type="button" class="btn-primary btn-glow" id="btn-res-next" data-run-start>${nextBtnLabel}${keyboard ? ' (Enter)' : ''}</button>`
              : `<button type="button" class="btn-primary btn-glow" id="btn-res-retry" data-run-start>⚡ 原路线重试${keyboard ? ' (R / Enter)' : ''}</button>
                 <button type="button" class="btn-secondary" id="btn-res-new-route" data-run-start>🔀 换条路线再跑</button>`
          }
          ${summary.canPracticeFailure ? '<button type="button" class="btn-secondary" id="btn-res-practice" data-run-start>🎯 练这段 · 不计成绩</button>' : ''}
          <button type="button" class="btn-secondary" id="btn-res-shop">🛒 去商店变强${shopReadyText}</button>
          <button type="button" class="btn-secondary" id="btn-res-archive">📖 查看逃亡档案</button>
          <button type="button" class="btn-ghost" id="btn-res-menu">🏠 返回主菜单</button>
        </div>
      </div>
    `;

    this.resultOverlay.querySelector('#btn-res-retry')?.addEventListener('click', () => this.runWhenReady(() => this.cb.onRestart()));
    this.resultOverlay.querySelector('#btn-res-new-route')?.addEventListener('click', () => this.runWhenReady(() => this.cb.onNewRoute()));
    this.resultOverlay.querySelector('#btn-res-practice')?.addEventListener('click', () => this.runWhenReady(() => this.cb.onFailurePractice?.()));
    this.resultOverlay.querySelector('#btn-res-next')?.addEventListener('click', () => this.runWhenReady(() => this.cb.onNextStage()));
    this.resultOverlay.querySelector('#btn-res-shop')!.addEventListener('click', () => this.cb.onEnterScreen('SHOP'));
    const archiveButton = this.resultOverlay.querySelector<HTMLButtonElement>('#btn-res-archive')!;
    archiveButton.addEventListener('click', () => this.archive.open(archiveButton));
    this.resultOverlay.querySelector('#btn-res-menu')!.addEventListener('click', () => this.cb.onEnterScreen('MENU'));
    this.syncRunStartButtons();

    requestAnimationFrame(() => {
      const primary = this.resultOverlay.querySelector('#btn-res-next, #btn-res-retry') as HTMLElement | null;
      primary?.focus();
    });
  }

  private showDailyResult(summary: RunSummary): void {
    const daily = summary.dailyChallenge!;
    const feedback = getDailyResultFeedback(daily);
    const keyboard = this.usesKeyboardHints();
    this.screenReturnFocus = this.mainMenu.querySelector<HTMLElement>('#btn-open-daily');
    const { descriptor, score, best } = daily;
    const rewardClaimed = sanitizeDailyChallenges(this.cb.getSave().dailyChallenges).rewardedDates.includes(descriptor.dateKey);
    this.resultOverlay.classList.remove('hidden');
    this.resultOverlay.innerHTML = `
      <div class="modal-card result-card daily-card ${score.completed ? 'victory' : 'defeat'}">
        <div class="result-badge">每日挑战 · ${descriptor.dateKey} · ${WORLD_META[descriptor.world].name}</div>
        <h2 class="result-title">${score.completed ? '今日挑战完成！' : '再向终点迈一步'}</h2>
        <p class="result-quote">${score.completed ? '你冲过了今天的终点。再跑一局，挑战更好的收集与连击。' : '原路线已经熟悉，下一次试着跑得更远。'}</p>
        <div class="result-stats result-stats-4">
          <div class="stat-box"><span>本次最远距离</span><strong>${score.distance.toFixed(1)} m</strong></div>
          <div class="stat-box"><span>本次收集</span><strong>${score.coins} 枚</strong></div>
          <div class="stat-box"><span>绊倒次数</span><strong>${score.stumbles} 次</strong></div>
          <div class="stat-box"><span>最高连击</span><strong>${score.maxCombo}</strong></div>
        </div>
        <div class="daily-result-feedback" data-tone="${feedback.tone}" role="status"><strong>${feedback.title}</strong><p>${feedback.detail}</p></div>
        ${this.formatDefeatCoach(summary)}
        <div class="daily-reward"><strong>当日首次完成奖励 +${daily.firstClearReward} 骷髅币</strong><span>本次实际入账 +${daily.walletCredit} 骷髅币</span><p>${daily.firstClearReward > daily.walletCredit ? '钱包已达上限，奖励按剩余容量入账。' : daily.firstClearReward > 0 ? '首通奖励已领取，后续挑战继续刷新成绩。' : rewardClaimed ? '这一天的首通奖励已经领取。' : '完成挑战即可领取尚未领取的当日首通奖励。'}</p></div>
        <div class="daily-best"><strong>${daily.isNewBest ? '刷新当日个人最佳' : '当日个人最佳'}</strong><p>${this.formatDailyScore(best)}</p></div>
        <p class="daily-note">记录归属 ${descriptor.dateKey}；跨零点重试仍保留本次日期、路线与规则。局内收集仅计成绩，普通进度与逃亡档案保持独立。</p>
        <div class="result-actions"><button type="button" class="btn-primary btn-glow" id="btn-res-retry" data-run-start>重试本日路线${keyboard ? ' (R / Enter)' : ''}</button>${summary.canPracticeFailure ? '<button type="button" class="btn-secondary" id="btn-res-practice" data-run-start>🎯 练这段 · 不计成绩</button>' : ''}<button type="button" class="btn-ghost" id="btn-res-menu">返回主菜单</button></div>
      </div>`;
    this.resultOverlay.querySelector('#btn-res-retry')!.addEventListener('click', () => this.runWhenReady(() => this.cb.onRestart()));
    this.resultOverlay.querySelector('#btn-res-practice')?.addEventListener('click', () => this.runWhenReady(() => this.cb.onFailurePractice?.()));
    this.resultOverlay.querySelector('#btn-res-menu')!.addEventListener('click', () => this.cb.onEnterScreen('MENU'));
    this.syncRunStartButtons();
    requestAnimationFrame(() => this.resultOverlay.querySelector<HTMLElement>('#btn-res-retry')?.focus());
  }

  private hasAffordableShopOption(save: SaveData): boolean {
    const canSkill = SKILL_CATALOG.some((sk) => {
      const cost = getSkillNextCost(save, sk.id);
      return cost !== null && save.skullies >= cost;
    });
    if (canSkill) return true;
    const bag = sanitizeConsumables(save.consumables);
    return CONSUMABLE_CATALOG.some((it) => bag[it.id] < CONSUMABLE_MAX_STACK && save.skullies >= it.cost);
  }
}
