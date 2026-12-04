import { BrowserWindow, Menu, Notification, Tray, app, clipboard, ipcMain, nativeImage, nativeTheme, powerMonitor, screen, shell } from 'electron';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { makeT, resolveLang } from '../shared/i18n';
import type { LoginMethod, ProviderId, ProviderSettings, SecretName, Settings, WindowMode } from '../shared/types';
import { closeAllBrowsers } from './browser/cdp';
import { sites } from './sites';
import { getAutoLaunch, setAutoLaunch } from './autostart';
import { Manager } from './manager';
import { APP_USER_MODEL_ID, effectiveMode, hwndFromBuffer, sendToBottomScript } from './platform';

const argv = process.argv;
const DEMO = argv.includes('--demo') || process.env.QG_DEMO === '1';
const START_HIDDEN = argv.includes('--hidden');
const DEV_URL = process.env.VITE_DEV_SERVER_URL;

if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);
if (process.env.QG_USER_DATA) app.setPath('userData', process.env.QG_USER_DATA);
if (process.env.QG_NO_GPU === '1') app.disableHardwareAcceleration();

const WIDTH = 400;
const MIN_H = 160;
const MAX_H = 1000;

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let manager: Manager;
let quitting = false;

const assetPath = (f: string) => path.join(app.getAppPath(), 'assets', f);

function lang() {
  return resolveLang(manager.settings.language, app.getLocale());
}

const liveNotifications = new Set<Notification>();

function notify(title: string, body: string): boolean {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title, body, icon: nativeImage.createFromPath(assetPath('icon.png')), silent: false });
  liveNotifications.add(n);
  const done = () => liveNotifications.delete(n);
  n.on('click', () => {
    showWindow();
    done();
  });
  n.on('close', done);
  n.on('failed', done);
  n.show();
  return true;
}

function clampToDisplay(x: number, y: number, h: number) {
  const area = screen.getDisplayNearestPoint({ x, y }).workArea;
  return {
    x: Math.min(Math.max(x, area.x), area.x + area.width - WIDTH),
    y: Math.min(Math.max(y, area.y), area.y + area.height - Math.min(h, area.height)),
  };
}

function createWindow() {
  const s = manager.settings;
  const primary = screen.getPrimaryDisplay().workArea;
  const initialH = 560;
  const pos = s.bounds
    ? clampToDisplay(s.bounds.x, s.bounds.y, initialH)
    : { x: primary.x + primary.width - WIDTH - 24, y: primary.y + 24 };
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  const material = isWin ? manager.material() : 'none';
  const nativeMaterial = material !== 'none';

  win = new BrowserWindow({
    width: DEMO ? 1700 : WIDTH,
    height: DEMO ? 1140 : initialH,
    ...(DEMO ? { center: true } : pos),
    show: false,
    frame: false,
    // Windows drops the DWM rounded corners / shadow of a frameless window when WS_THICKFRAME is off (resizable:false),
    // so with a system material the window stays resizable and user resizes are vetoed instead.
    resizable: nativeMaterial,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: !s.showInTaskbar,
    hasShadow: !DEMO,
    transparent: !DEMO && !nativeMaterial,
    backgroundColor: DEMO ? '#0d0f1a' : '#00000000',
    vibrancy: isMac ? 'under-window' : undefined,
    visualEffectState: 'active',
    backgroundMaterial: nativeMaterial ? material : undefined,
    title: 'QuotaGlass',
    icon: nativeImage.createFromPath(assetPath('icon.png')),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  applyWindowMode();
  win.setMenuBarVisibility(false);
  if (nativeMaterial) win.on('will-resize', (e) => e.preventDefault());
  win.on('blur', () => scheduleSendToBottom());
  win.on('show', () => scheduleSendToBottom());

  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'));

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  win.once('ready-to-show', () => {
    if (!START_HIDDEN) win?.show();
  });
  let moveTimer: NodeJS.Timeout | null = null;
  win.on('move', () => {
    if (DEMO || !win) return;
    if (moveTimer) clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      const [x, y] = win!.getPosition();
      manager.updateSettings({ bounds: { x, y } });
    }, 400);
  });
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win?.hide();
    }
  });
}

function applyWindowMode() {
  if (!win) return;
  const mode = effectiveMode(manager.settings.windowMode, process.platform);
  const top = mode === 'top';
  win.setAlwaysOnTop(top, 'floating');
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(top, { visibleOnFullScreen: true });
  scheduleSendToBottom();
}

let bottomTimer: NodeJS.Timeout | null = null;
/** "Pin to desktop" (Windows only, experimental): after the widget loses focus, push it to the bottom of the z-order. */
function scheduleSendToBottom() {
  if (process.platform !== 'win32' || !win || effectiveMode(manager.settings.windowMode, process.platform) !== 'desktop') return;
  if (bottomTimer) clearTimeout(bottomTimer);
  bottomTimer = setTimeout(() => {
    if (!win || win.isDestroyed() || win.isFocused()) return;
    const script = sendToBottomScript(hwndFromBuffer(win.getNativeWindowHandle()));
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true }, (err) => err && console.error('send-to-bottom failed', err.message));
  }, 200);
}

function toggleWindow() {
  if (!win) return;
  if (win.isVisible()) win.hide();
  else showWindow();
}

/** A tray click on a widget that is hidden behind other windows (normal / desktop mode) raises it instead of hiding it. */
function trayClick() {
  if (!win) return;
  const mode = effectiveMode(manager.settings.windowMode, process.platform);
  if (win.isVisible() && mode !== 'top' && !win.isFocused()) showWindow();
  else toggleWindow();
}

function showWindow() {
  if (!win) return;
  win.show();
  win.focus();
  if (manager.stale(2 * 60_000)) void manager.refreshAll();
}

function buildTray() {
  const t = makeT(lang());
  if (!tray) {
    if (process.platform === 'win32') {
      // multi-size .ico (16-64 px, coloured so it reads on light and dark taskbars)
      tray = new Tray(nativeImage.createFromPath(assetPath('tray.ico')));
    } else {
      const icon = nativeImage.createFromPath(assetPath(process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png'));
      if (process.platform === 'darwin') icon.setTemplateImage(true);
      tray = new Tray(icon.resize({ width: 18, height: 18 }));
    }
    tray.on('click', trayClick);
    tray.on('double-click', showWindow);
  }
  const s = manager.settings;
  const mode = s.windowMode;
  const setMode = (m: WindowMode) => {
    manager.updateSettings({ windowMode: m });
    applyWindowMode();
  };
  tray.setToolTip(t('tray.tooltip'));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('common.show'), click: showWindow },
      { label: t('tray.refreshAll'), click: () => void manager.refreshAll() },
      { type: 'separator' },
      {
        label: t('tray.windowMode'),
        submenu: (['top', 'normal', ...(process.platform === 'win32' ? ['desktop'] : [])] as WindowMode[]).map((m) => ({ label: t(`settings.mode.${m}`), type: 'radio' as const, checked: mode === m, click: () => setMode(m) })),
      },
      {
        label: t('tray.taskbar'),
        type: 'checkbox',
        checked: s.showInTaskbar,
        click: (i) => {
          manager.updateSettings({ showInTaskbar: i.checked });
          win?.setSkipTaskbar(!i.checked);
        },
      },
      { label: t('tray.autoLaunch'), type: 'checkbox', checked: s.autoLaunch, click: (i) => setLaunch(i.checked) },
      { label: t('common.settings'), click: () => { showWindow(); win?.webContents.send('open-settings'); } },
      { label: t('settings.alerts.test'), click: () => void manager.testNotification() },
      { type: 'separator' },
      { label: t('common.quit'), click: () => { quitting = true; app.quit(); } },
    ]),
  );
}

function setLaunch(on: boolean) {
  try {
    setAutoLaunch(on);
  } catch (e) {
    console.error('autostart failed', e);
  }
  manager.updateSettings({ autoLaunch: getAutoLaunch() });
}

function wireIpc() {
  ipcMain.handle('state:get', () => manager.getState());
  ipcMain.handle('refresh', (_e, id?: ProviderId) => (id ? manager.refresh(id) : manager.refreshAll()));
  ipcMain.handle('settings:save', (_e, patch: Partial<Omit<Settings, 'providers'>>) => {
    manager.updateSettings(patch);
    if (patch.theme) nativeTheme.themeSource = patch.theme;
    if (patch.windowMode !== undefined) applyWindowMode();
    if (patch.showInTaskbar !== undefined) win?.setSkipTaskbar(!patch.showInTaskbar);
    if (patch.autoLaunch !== undefined) setLaunch(patch.autoLaunch);
  });
  ipcMain.handle('provider:save', (_e, id: ProviderId, patch: Partial<ProviderSettings>) => manager.updateProvider(id, patch));
  ipcMain.handle('secret:set', (_e, name: SecretName, value: string | null) => manager.setSecret(name, value));
  ipcMain.handle('web:login', (_e, id: ProviderId, method?: LoginMethod) => manager.webLogin(id, win, method === 'embedded' ? 'embedded' : 'browser'));
  ipcMain.handle('web:finish', () => manager.webFinishLogin());
  ipcMain.handle('web:cancel', () => manager.webCancelLogin());
  ipcMain.handle('web:open-page', (_e, id: ProviderId) => {
    const s = sites();
    if (id === 'deepseek' || id === 'grok') void shell.openExternal(id === 'deepseek' ? s.deepseek.signInUrl : s.grok.signInUrl);
  });
  ipcMain.handle('web:import', (_e, id: ProviderId, text: string) => manager.importSession(id, text));
  ipcMain.handle('web:logout', (_e, id: ProviderId) => manager.webLogout(id));
  ipcMain.handle('notify:test', () => manager.testNotification());
  ipcMain.on('relaunch', () => {
    quitting = true;
    app.relaunch();
    app.exit(0);
  });
  ipcMain.handle('copy', (_e, text: string) => {
    if (typeof text === 'string' && text.length < 500) clipboard.writeText(text);
  });
  ipcMain.on('resize', (_e, h: number) => {
    if (DEMO || !win || !Number.isFinite(h)) return;
    const height = Math.round(Math.min(MAX_H, Math.max(MIN_H, h)));
    const [x, y] = win.getPosition();
    const area = screen.getDisplayNearestPoint({ x, y }).workArea;
    const ny = Math.max(area.y, Math.min(y, area.y + area.height - height));
    win.setBounds({ x, y: ny, width: WIDTH, height });
  });
  ipcMain.on('hide', () => win?.hide());
  ipcMain.on('quit', () => {
    quitting = true;
    app.quit();
  });
  ipcMain.on('open-external', (_e, url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(() => {
    manager = new Manager(DEMO, { notify, supported: () => Notification.isSupported() });
    if (process.env.QG_MOCK_ALL === '1') {
      for (const id of ['deepseek', 'grok'] as ProviderId[]) manager.updateProvider(id, { mock: true });
    }
    nativeTheme.themeSource = manager.settings.theme;
    wireIpc();
    createWindow();
    buildTray();

    let last = '';
    manager.subscribe(() => {
      const state = manager.getState();
      win?.webContents.send('state', state);
      const key = [state.settings.language, state.settings.windowMode, state.settings.showInTaskbar, state.settings.autoLaunch].join('|');
      if (key !== last) {
        last = key;
        buildTray();
      }
    });
    nativeTheme.on('updated', () => win?.webContents.send('state', manager.getState()));
    powerMonitor.on('resume', () => setTimeout(() => void manager.autoRefresh(), 3000));
    manager.start();
  });
  app.on('window-all-closed', () => undefined);
  app.on('before-quit', () => {
    quitting = true;
    void closeAllBrowsers();
  });
}
