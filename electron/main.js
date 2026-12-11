'use strict';

const { app, BrowserWindow, ipcMain, shell, nativeImage, session } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');
const { createApp } = require('../server/app');
const { loadConfig } = require('../server/config');
const { startHttpsProxy } = require('../server/https-proxy');

const config = loadConfig();
let mainWindow = null;
let serverInstance = null;
let serverApp = null;
let httpsProxy = null;
let actualPort = config.port || 45871;
let updatesBound = false;
let normalBounds = null;
let compact = false;
let updateState = {
  status: 'idle',
  version: app.getVersion(),
  progress: 0,
  message: '',
  configured: false,
  portable: false
};

app.setName('Nothing');

// Move the profile created by previous Volna builds into the Nothing folder.
// Accounts, library, settings and the encrypted data key survive the rename.
try {
  const appData = app.getPath('appData');
  const legacyDir = path.join(appData, 'Volna');
  const nothingDir = path.join(appData, 'Nothing');
  if (fs.existsSync(legacyDir) && !fs.existsSync(nothingDir)) {
    try {
      fs.renameSync(legacyDir, nothingDir);
    } catch {
      try {
        fs.cpSync(legacyDir, nothingDir, { recursive: true, errorOnExist: false });
      } catch (err) {
        console.warn('[migration] Не удалось перенести профиль Volna:', err.message);
      }
    }
  }
} catch {
  // Migration is best-effort; a fresh profile still works.
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-features', 'HardwareMediaKeyHandling');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function startServerOnce(port) {
  return new Promise((resolve, reject) => {
    const dataDir = process.env.NOTHING_DATA || process.env.VOLNA_DATA || path.join(app.getPath('userData'), 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const application = createApp({ dataDir, config });
    const host = String((config.network && config.network.host) || config.host || '127.0.0.1');
    const server = application.listen(port, host);
    server.once('listening', () => resolve({ server, application, port }));
    server.once('error', (err) => reject(err));
  });
}

function startHttpsCallback() {
  if (config.httpsProxy === false) return;
  const pfxPath = process.resourcesPath
    ? path.join(process.resourcesPath, 'certs', 'localhost.pfx')
    : path.join(__dirname, '..', 'certs', 'localhost.pfx');
  try {
    httpsProxy = startHttpsProxy({
      port: Number(config.httpsProxyPort) || 45872,
      targetPort: actualPort,
      pfxPath
    });
  } catch (err) {
    console.error('HTTPS callback не запущен:', err.message);
  }
}

async function startServer() {
  const base = Number(config.port) || 45871;
  for (let offset = 0; offset < 8; offset += 1) {
    try {
      const result = await startServerOnce(base + offset);
      serverInstance = result.server;
      serverApp = result.application;
      actualPort = result.port;
      return;
    } catch (err) {
      if (err.code !== 'EADDRINUSE') throw err;
      try {
        const health = await fetch(`http://127.0.0.1:${base + offset}/api/health`);
        if (health.ok) {
          actualPort = base + offset;
          return;
        }
      } catch {
        // порт занят другим приложением — пробуем следующий
      }
    }
  }
  throw new Error('Не удалось запустить локальный сервер');
}

function isPortableBuild() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR);
}

function updateFeedUrl() {
  const updates = config.updates || {};
  if (updates.url) return { provider: 'generic', url: updates.url };
  if (updates.owner && updates.repo) {
    return { provider: 'github', owner: updates.owner, repo: updates.repo, releaseType: 'release' };
  }
  return null;
}

function sendUpdateState(patch = {}) {
  updateState = { ...updateState, ...patch };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:state', updateState);
  }
  return updateState;
}

function configureUpdates() {
  const feed = updateFeedUrl();
  const portable = isPortableBuild();
  const configured = Boolean(feed && app.isPackaged && !portable);
  sendUpdateState({
    version: app.getVersion(),
    portable,
    configured,
    message: !app.isPackaged
      ? 'Автообновление доступно только в собранном приложении'
      : portable
        ? 'Portable-версия не поддерживает автообновление — скачайте новую сборку вручную'
        : feed
          ? 'Проверка обновлений включена'
          : 'Источник обновлений не настроен'
  });
  if (!configured || updatesBound) return;
  updatesBound = true;

  autoUpdater.setFeedURL(feed);
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => sendUpdateState({ status: 'checking', message: 'Проверяем обновления…' }));
  autoUpdater.on('update-available', (info) =>
    sendUpdateState({ status: 'available', version: info.version, progress: 0, message: `Доступна версия ${info.version}` })
  );
  autoUpdater.on('update-not-available', () =>
    sendUpdateState({ status: 'up-to-date', progress: 0, message: 'У вас актуальная версия' })
  );
  autoUpdater.on('download-progress', (progress) =>
    sendUpdateState({
      status: 'downloading',
      progress: Number(progress.percent) || 0,
      message: `Загрузка ${Math.round(Number(progress.percent) || 0)}%`
    })
  );
  autoUpdater.on('update-downloaded', (info) =>
    sendUpdateState({
      status: 'downloaded',
      version: info.version,
      progress: 100,
      message: 'Обновление загружено — перезапустите Nothing'
    })
  );
  autoUpdater.on('error', (err) =>
    sendUpdateState({ status: 'error', message: String(err && err.message ? err.message : err) })
  );

  if (config.updates && config.updates.autoCheck === false) return;
  autoUpdater.checkForUpdates().catch((err) => {
    sendUpdateState({ status: 'error', message: String(err && err.message ? err.message : err) });
  });
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1040,
    minHeight: 660,
    show: false,
    frame: false,
    backgroundColor: '#0a0a0c',
    title: 'Nothing',
    icon: fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      backgroundThrottling: false,
      spellcheck: false
    }
  });

  mainWindow.loadURL(`http://127.0.0.1:${actualPort}/`);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://127.0.0.1:${actualPort}`) && !url.startsWith(`http://localhost:${actualPort}`)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    }
  });
}

ipcMain.handle('window:minimize', () => mainWindow && mainWindow.minimize());
ipcMain.handle('window:toggle-maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return mainWindow.isMaximized();
});
ipcMain.handle('window:close', () => mainWindow && mainWindow.close());
ipcMain.handle('window:is-maximized', () => Boolean(mainWindow && mainWindow.isMaximized()));

// Mini-player: shrink the window to a compact always-on-top strip.
ipcMain.handle('window:set-compact', (event, enabled) => {
  if (!mainWindow) return false;
  const next = Boolean(enabled);
  if (next === compact) return compact;
  compact = next;
  try {
    if (next) {
      normalBounds = mainWindow.getBounds();
      mainWindow.setMinimumSize(360, 132);
      mainWindow.setAlwaysOnTop(true, 'floating');
      mainWindow.setResizable(false);
      mainWindow.setBounds({ width: 460, height: 148 });
    } else {
      mainWindow.setResizable(true);
      mainWindow.setAlwaysOnTop(false);
      mainWindow.setMinimumSize(1040, 660);
      if (normalBounds) mainWindow.setBounds(normalBounds);
      else mainWindow.maximize();
    }
  } catch {
    // Геометрия окна не критична — режим всё равно применится в UI.
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('window:compact', compact);
  }
  return compact;
});

ipcMain.handle('window:get-compact', () => compact);
ipcMain.handle('shell:open-external', (event, url) => {
  if (/^https?:/i.test(String(url))) return shell.openExternal(String(url));
  return false;
});
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  platform: process.platform,
  port: actualPort,
  dataDir: app.getPath('userData')
}));
ipcMain.handle('update:status', () => updateState);
ipcMain.handle('update:check', async () => {
  if (!updateState.configured) return updateState;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    sendUpdateState({ status: 'error', message: String(err && err.message ? err.message : err) });
  }
  return updateState;
});
ipcMain.handle('update:download', async () => {
  if (!updateState.configured) return updateState;
  if (updateState.status === 'downloading' || updateState.status === 'downloaded') return updateState;
  try {
    await autoUpdater.downloadUpdate();
  } catch (err) {
    sendUpdateState({ status: 'error', message: String(err && err.message ? err.message : err) });
  }
  return updateState;
});
ipcMain.handle('update:install', () => {
  if (!updateState.configured) return false;
  autoUpdater.quitAndInstall(false, true);
  return true;
});

app.whenReady().then(async () => {
  try {
    await session.defaultSession.clearCache();
  } catch {
    // кэш не критичен — просто продолжаем запуск
  }
  try {
    await startServer();
    startHttpsCallback();
  } catch (err) {
    console.error('Server start failed:', err);
  }
  createWindow();
  configureUpdates();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (httpsProxy) httpsProxy.close();
  if (serverInstance) serverInstance.close();
  if (serverApp && serverApp.locals && serverApp.locals.store) serverApp.locals.store.flush();
  if (serverApp && serverApp.locals && serverApp.locals.socialStore) serverApp.locals.socialStore.flush();
});
