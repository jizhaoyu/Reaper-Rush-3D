const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, ipcMain, net, protocol } = require('electron');

const APP_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(APP_ROOT, 'dist');
const ICON_PATH = path.join(APP_ROOT, 'build', 'icon.png');
const IS_SMOKE = process.argv.includes('--fred-smoke');
if (IS_SMOKE) {
  // Source and packaged smoke runs must never write into the player's profile.
  const profileArg = process.argv.find((a) => a.startsWith('--fred-profile-dir='));
  const profileDir = profileArg
    ? path.resolve(profileArg.slice('--fred-profile-dir='.length))
    : fs.mkdtempSync(path.join(app.getPath('temp'), 'running-fred-smoke-'));
  fs.mkdirSync(profileDir, { recursive: true });
  app.setPath('userData', profileDir);
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-webgl2');

function createMainWindow() {
  const win = new BrowserWindow({
    title: '狂奔费雷德 — Running Fred 3D',
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#120d1a',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: true,
    },
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.key === 'F11' || (input.alt && input.key === 'Enter'))) {
      event.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });

  win.once('ready-to-show', () => {
    if (!IS_SMOKE) {
      win.maximize();
    }
    win.show();
  });

  win.loadURL('app://running-fred/index.html');
  return win;
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  protocol.handle('app', async (request) => {
    const reqUrl = new URL(request.url);
    const rawPath = reqUrl.pathname === '/' ? 'index.html' : decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
    const targetPath = path.resolve(DIST_DIR, rawPath);
    const safePrefix = DIST_DIR + path.sep;
    if (targetPath !== DIST_DIR && !targetPath.startsWith(safePrefix)) {
      return new Response('Forbidden', { status: 403 });
    }
    if (!fs.existsSync(targetPath)) {
      return new Response('Not Found', { status: 404 });
    }
    const resp = await net.fetch(pathToFileURL(targetPath).toString());
    if (rawPath.endsWith('.html')) {
      const headers = new Headers(resp.headers);
      headers.set(
        'Content-Security-Policy',
        "default-src 'self' app: data: blob:; script-src 'self' app:; style-src 'self' app: 'unsafe-inline'; img-src 'self' app: data: blob:; connect-src 'self' app: data: blob:; worker-src 'self' app: blob:;"
      );
      return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers });
    }
    if (rawPath.endsWith('.glb')) {
      const headers = new Headers(resp.headers);
      headers.set('Content-Type', 'model/gltf-binary');
      return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers });
    }
    return resp;
  });

  ipcMain.handle('desktop:toggle-fullscreen', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return false;
    const next = !win.isFullScreen();
    win.setFullScreen(next);
    return next;
  });

  ipcMain.handle('desktop:is-fullscreen', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win ? win.isFullScreen() : false;
  });

  ipcMain.on('desktop:quit', () => {
    app.quit();
  });

  const mainWindow = createMainWindow();

  if (IS_SMOKE) {
    const errors = [];
    const warnings = [];
    mainWindow.webContents.on('console-message', (ev) => {
      const lvl = ev.level;
      const msg = ev.message;
      if (lvl === 'error' || (typeof lvl === 'number' && lvl >= 3)) errors.push(msg);
      else if (lvl === 'warning' || lvl === 2) warnings.push(msg);
    });
    mainWindow.webContents.on('render-process-gone', (_ev, details) => {
      errors.push(`render-process-gone: ${details.reason}`);
    });
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const shotDirArg = process.argv.find((a) => a.startsWith('--fred-shot-dir='));
        const shotDir = shotDirArg ? shotDirArg.slice('--fred-shot-dir='.length) : path.join(app.getPath('userData'), 'screenshots');
        fs.mkdirSync(shotDir, { recursive: true });

        const snap = async (name) => {
          // Settlement DOM changes can precede the compositor frame captured by Electron.
          await mainWindow.webContents.executeJavaScript(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
          const img = await mainWindow.webContents.capturePage();
          fs.writeFileSync(path.join(shotDir, name), img.toPNG());
        };

        const waitForGame = async (expression, timeout = 30000) => {
          const deadline = Date.now() + timeout;
          while (Date.now() < deadline) {
            if (await mainWindow.webContents.executeJavaScript(expression)) return;
            await new Promise((r) => setTimeout(r, 100));
          }
          throw new Error('Smoke wait timed out: ' + expression);
        };
        // Wait for actual track readiness instead of depending on model-load timing.
        await waitForGame(`Boolean(window.__FRED_DEBUG__ && document.getElementById('btn-quick-play') && !document.getElementById('btn-quick-play').disabled)`);
        await snap('01_menu.png');

        // 若存在商店按钮，截一张换装商店
        const shopOpened = await mainWindow.webContents.executeJavaScript(`
          (() => {
            const btn = document.getElementById('btn-open-shop');
            if (!btn) return false;
            btn.click();
            return true;
          })()
        `);
        if (shopOpened) {
          await new Promise((r) => setTimeout(r, 600));
          await snap('02_shop.png');
          await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-shop-back')?.click()`);
          await new Promise((r) => setTimeout(r, 300));
        }

        // 进入古堡奔跑
        const started = await mainWindow.webContents.executeJavaScript(`
          (() => {
            const debug = window.__FRED_DEBUG__;
            const btn = document.getElementById('btn-quick-play') || document.getElementById('btn-start');
            if (btn) btn.click();
            return {
              hasDebug: Boolean(debug),
              modelsLoaded: debug?.getLoadedModelKeys ? debug.getLoadedModelKeys() : [],
              isElectron: Boolean(window.desktopApp?.isElectron),
              webglHidden: document.getElementById('webgl-error')?.classList.contains('hidden') ?? true
            };
          })()
        `);
        if (!started.hasDebug || !started.isElectron || !started.webglHidden || started.modelsLoaded.length < 20) {
          throw new Error('Electron startup failed: ' + JSON.stringify(started));
        }
        await new Promise((r) => setTimeout(r, 1500));
        await snap('03_manor_run.png');

        // 若暴露了调试句柄，再快速预览危险洞窟、高空尖塔与惨死/温和特效
        const extraStates = await mainWindow.webContents.executeJavaScript(`
          (async () => {
            const d = window.__FRED_DEBUG__;
            if (!d) return null;
            return {
              fps: document.getElementById('hud-fps')?.textContent || '',
              distance: d.getSnapshot?.().distance ?? 0
            };
          })()
        `);

        // 切换危险洞窟截屏
        const hasCave = await mainWindow.webContents.executeJavaScript(`
          (() => {
            const d = window.__FRED_DEBUG__;
            if (!d?.startMode) return false;
            d.startMode('endless', 'caves', 1);
            return true;
          })()
        `);
        if (hasCave) {
          await new Promise((r) => setTimeout(r, 1200));
          await snap('04_caves_run.png');
          await mainWindow.webContents.executeJavaScript(`window.__FRED_DEBUG__.startMode('endless', 'stakes', 1)`);
          await new Promise((r) => setTimeout(r, 1200));
          await snap('05_stakes_run.png');
          // 预览高穹顶室内关（惊悚古堡第3关：爆桶地窖）与高墙攀爬实景
          await mainWindow.webContents.executeJavaScript(`window.__FRED_DEBUG__.startMode('adventure', 'manor', 3)`);
          await new Promise((r) => setTimeout(r, 1200));
          await snap('07_manor_vaulted.png');
          await mainWindow.webContents.executeJavaScript(`window.__FRED_DEBUG__.previewWallClimb('left')`);
          await new Promise((r) => setTimeout(r, 180));
          await snap('08_wall_climb.png');
          await new Promise((r) => setTimeout(r, 260));
          await snap('09_wall_climb_stride.png');
          await mainWindow.webContents.executeJavaScript(`window.__FRED_DEBUG__.previewWallKick()`);
          await new Promise((r) => setTimeout(r, 140));
          await snap('10_wall_kick.png');
          // 预览死神 Grimmy 侧翼切入逼近、特技连击/擦肩 HUD+速度线，以及 8 款新 Blender 机关集合实景！
          await mainWindow.webContents.executeJavaScript(`window.__FRED_DEBUG__.startMode('adventure', 'manor', 2)`);
          await new Promise((r) => setTimeout(r, 500));
          await mainWindow.webContents.executeJavaScript(`window.__FRED_DEBUG__.previewGrimmyFlank()`);
          await new Promise((r) => setTimeout(r, 240));
          await snap('11_grimmy_flank.png');
          await mainWindow.webContents.executeJavaScript(`window.__FRED_DEBUG__.previewComboNearMiss()`);
          await new Promise((r) => setTimeout(r, 180));
          await snap('12_combo_nearmiss.png');
          await mainWindow.webContents.executeJavaScript(`window.__FRED_DEBUG__.previewTrapShowcase()`);
          await new Promise((r) => setTimeout(r, 220));
          await snap('13_new_traps_showcase.png');
          // 触发一次温和模式惨死预览
          await mainWindow.webContents.executeJavaScript(`window.__FRED_DEBUG__.setMildMode(true); window.__FRED_DEBUG__.triggerTestDeath('SLICED');`);
          await new Promise((r) => setTimeout(r, 500));
          await snap('06_death_mild.png');
        }

        // Exercise the isolated daily run through the same startup and settlement paths.
        const dailyStarted = await mainWindow.webContents.executeJavaScript(`
          (() => {
            const d = window.__FRED_DEBUG__;
            if (!d?.startDaily) return null;
            d.startDaily();
            const snap = d.getSnapshot();
            return { date: snap.dailyDate, target: snap.targetDistance, countdown: snap.countdownSec, pace: snap.dailyPace,
              seed: d.getRouteSeed(), inventory: [snap.reviveTotems, snap.chronoCharms, snap.rocketStarts] };
          })()
        `);
        if (!dailyStarted?.date || dailyStarted.target !== 612.4 || !(dailyStarted.countdown > 0) || dailyStarted.pace?.state !== 'first' ||
            dailyStarted.inventory.some((count) => count !== 0)) {
          throw new Error('Daily challenge startup failed: ' + JSON.stringify(dailyStarted));
        }
        await waitForGame(`window.__FRED_DEBUG__.getSnapshot().countdownSec <= 0`);
        await waitForGame(`document.getElementById('hud-daily-pace') && !document.getElementById('hud-daily-pace').classList.contains('hidden')`);
        await new Promise((r) => setTimeout(r, 150));
        await snap('14_daily_run.png');
        const dailySettled = await mainWindow.webContents.executeJavaScript(`
          (() => {
            const before = JSON.parse(localStorage.getItem('running_fred_save_v1'));
            const date = window.__FRED_DEBUG__.getSnapshot().dailyDate;
            window.__FRED_DEBUG__.triggerTestVictory();
            const after = JSON.parse(localStorage.getItem('running_fred_save_v1'));
            const expectedCredit = before.dailyChallenges?.rewardedDates?.includes(date) ? 0 : Math.min(100, 9999999-before.skullies);
            return { date, credit: after.skullies-before.skullies, expectedCredit,
              attemptsIncremented: after.dailyChallenges?.records[date]?.attempts === (before.dailyChallenges?.records[date]?.attempts || 0) + 1,
              claimed: after.dailyChallenges?.rewardedDates?.includes(date),
              completed: after.dailyChallenges?.records[date]?.best?.completed,
              progressUnchanged: ['runArchive','adventureStars','skills','consumables','unlockedStageByWorld','bestEndlessDistance','lastPlayed'].every(key => JSON.stringify(before[key]) === JSON.stringify(after[key])),
              result: document.getElementById('screen-result')?.textContent || '' };
          })()
        `);
        if (!dailySettled.attemptsIncremented || !dailySettled.claimed || !dailySettled.completed ||
            dailySettled.credit !== dailySettled.expectedCredit || !dailySettled.progressUnchanged || !dailySettled.result.includes('每日')) {
          throw new Error('Daily challenge settlement failed: ' + JSON.stringify(dailySettled));
        }
        await snap('15_daily_result.png');
        const dailyRepeated = await mainWindow.webContents.executeJavaScript(`
          (() => {
            const date = window.__FRED_DEBUG__.getSnapshot().dailyDate;
            const before = JSON.parse(localStorage.getItem('running_fred_save_v1'));
            window.__FRED_DEBUG__.restartRun();
            const pace = window.__FRED_DEBUG__.getSnapshot().dailyPace;
            const seed = window.__FRED_DEBUG__.getRouteSeed();
            window.__FRED_DEBUG__.triggerTestVictory();
            const after = JSON.parse(localStorage.getItem('running_fred_save_v1'));
            return { credit: after.skullies-before.skullies, seed, pace,
              attemptsIncremented: after.dailyChallenges.records[date].attempts === before.dailyChallenges.records[date].attempts+1 };
          })()
        `);
        if (dailyRepeated.credit !== 0 || !dailyRepeated.attemptsIncremented || dailyRepeated.seed !== dailyStarted.seed || dailyRepeated.pace?.state !== 'completed') {
          throw new Error('Daily challenge retry failed: ' + JSON.stringify(dailyRepeated));
        }
        console.log('ELECTRON_SMOKE_RESULT', JSON.stringify({ started, extraStates, dailyStarted, dailySettled, dailyRepeated, errors, warnings, shotDir, profileDir: app.getPath('userData') }));
        app.exit(errors.length > 0 || !started.webglHidden ? 1 : 0);
      } catch (err) {
        console.error('ELECTRON_SMOKE_FAIL', err);
        app.exit(1);
      }
    });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
