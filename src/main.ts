import './style.css';
import { DEFAULT_USER_PREFERENCES } from './core/constants';
import { sanitizeUserPreferences } from './core/storage';
import { RunningFredGame } from './game/RunningFredGame';
import { HudController } from './ui/hudController';
import { MenuController } from './ui/menuController';

function checkWebGL2(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');
  const errBox = document.getElementById('webgl-error');
  if (!canvas || !uiRoot || !errBox) return;

  if (!checkWebGL2()) {
    document.getElementById('loading-status')?.classList.add('hidden');
    errBox.classList.remove('hidden');
    return;
  }

  let game!: RunningFredGame;
  let menu!: MenuController;

  const hud = new HudController(uiRoot, {
    onPause: () => game.togglePause(),
    onReturnToRun: () => game.returnToFullRun(),
    onToggleMild: () => game.toggleMildMode(),
    onToggleMute: () => game.toggleMute(),
    onVirtualInput: (action, active) => game.triggerVirtualInput(action, active),
    onUsePocketItem: (id) => game.usePocketConsumable(id),
  });

  game = new RunningFredGame(canvas, {
    isModalInteraction: () => menu?.hasModalInteraction() ?? false,
    onHudUpdate: (snap) => hud.update(snap),
    onScreenChange: (screen) => menu.setScreen(screen),
    onRunFinished: (summary) => menu.showRunResult(summary),
    onToast: (msg, accent) => hud.showToast(msg, accent),
    onFloatingPopup: (xPct, yPct, msg, accent) => hud.spawnFloatingPopup(xPct, yPct, msg, accent),
    onSaveChanged: () => menu.refreshAll(),
  });

  menu = new MenuController(uiRoot, hud, {
    getSave: () => game.save,
    getSnapshot: () => game.getSnapshot(),
    onSaveUpdated: () => game.syncSaveAndSkin(),
    onApplyPreferences: (prefs) => game.applyUserPreferences(prefs),
    onStartRun: (mode, world, stage) => game.startRun(mode, world, stage),
    getSelectedScenery: (world) => game.getSelectedScenery(world),
    onSelectScenery: (world, id) => game.selectScenery(world, id),
    onStartPractice: () => game.startPractice(),
    onFailurePractice: () => game.startFailurePractice(),
    onStartDailyChallenge: (descriptor) => game.startDailyChallenge(descriptor),
    onNewRoute: () => game.startNewRoute(),
    onEnterScreen: (screen) => game.enterMenuScreen(screen),
    onPreviewSkin: (skin) => game.previewSkin(skin),
    onFlipShopAvatar: () => game.flipShopAvatar(),
    onToggleMild: () => game.toggleMildMode(),
    onToggleMute: () => game.toggleMute(),
    onToggleQuality: () => game.toggleGraphicsQuality(),
    onResume: () => game.togglePause(),
    onRestart: () => game.restartRun(),
    onNextStage: () => game.nextAdventureStage(),
    onToast: (msg, accent) => hud.showToast(msg, accent),
    onSoundShop: () => game.sound.playShopBuy(),
    onPreviewSfx: () => game.sound.playSliderPreview(),
  });

  await game.init();
  document.getElementById('loading-status')?.classList.add('hidden');
  const initialPrefs = sanitizeUserPreferences(game.save.preferences, DEFAULT_USER_PREFERENCES);
  game.applyUserPreferences(initialPrefs);
  hud.setTouchControlsMode(initialPrefs.touchControls);
  // Let the menu paint before preparing the remaining course assets.
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await game.prepareTrack();
  menu.setTrackLoading(false);
}

void bootstrap().catch((error: unknown) => {
  console.error('游戏初始化失败', error);
  const status = document.getElementById('loading-status');
  const message = document.getElementById('loading-message');
  if (message) message.textContent = '游戏加载失败，请关闭后重新打开游戏。';
  status?.classList.remove('hidden');
});
