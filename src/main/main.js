const { app, BrowserWindow, ipcMain, shell, dialog, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { TorService, DEFAULT_SOCKS_PORT } = require('./tor-service');
const { loadLocales } = require('./locale-service');

let mainWindow;
let torService;
let locales = [];
let quitStopRequested = false;

const defaults = Object.freeze({
  bridges: '',
  mode: 'static',
  bundlePath: '',
  exitCountry: '',
  language: 'en',
});

function portableDataDirectory() {
  return path.join(launcherDirectory(), 'data');
}

function settingsPath() {
  return path.join(portableDataDirectory(), 'settings.json');
}

function readSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    const exitCountry = typeof source.exitCountry === 'string' ? source.exitCountry.trim().toUpperCase() : '';
    return {
      ...defaults,
      bridges: typeof source.bridges === 'string' ? source.bridges : defaults.bridges,
      bundlePath: typeof source.bundlePath === 'string' ? source.bundlePath : defaults.bundlePath,
      exitCountry: /^[A-Z]{2}$/.test(exitCountry) ? exitCountry : defaults.exitCountry,
      mode: source.mode === 'auto' ? 'auto' : 'static',
      language: /^[a-z0-9-]{2,8}$/i.test(String(source.language || '')) ? String(source.language).toLowerCase() : 'en',
    };
  } catch {
    return { ...defaults };
  }
}

function saveSettings(settings) {
  fs.mkdirSync(portableDataDirectory(), { recursive: true });
  const target = settingsPath();
  const tempPath = `${target}.tmp`;
  try {
    // Write-then-rename: a crash mid-write must not truncate the only copy
    // of settings.json (readSettings would silently fall back to defaults).
    fs.writeFileSync(tempPath, `${JSON.stringify(settings, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, target);
  } catch (error) {
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // Best-effort cleanup of the temp file.
    }
    throw error;
  }
}

function launcherDirectory() {
  return app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..', '..');
}

if (app.isPackaged) {
  const electronProfile = path.join(portableDataDirectory(), 'electron-profile');
  fs.mkdirSync(electronProfile, { recursive: true });
  app.setPath('userData', electronProfile);
  app.setPath('sessionData', path.join(electronProfile, 'session'));
  app.setPath('logs', path.join(electronProfile, 'logs'));
}

// A second process would fight over the fixed SOCKS/Control ports, the
// shared torrc and the control cookie in the portable data directory.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 920,
    minHeight: 660,
    backgroundColor: '#0c1220',
    show: false,
    title: 'Tor Bridge Launcher',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

function sendEvent(event) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('tor:event', event);
}

function cleanInput(input) {
  return {
    bridges: String(input?.bridges || '').trim(),
    mode: input?.mode === 'auto' ? 'auto' : 'static',
    bundlePath: String(input?.bundlePath || '').trim(),
    exitCountry: String(input?.exitCountry || '').trim().toUpperCase(),
  };
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  const runtimeRoot = path.join(portableDataDirectory(), 'tor-runtime');
  torService = new TorService({ runtimeRoot, onEvent: sendEvent });
  locales = loadLocales({
    builtInDirectory: path.join(__dirname, '..', 'locales'),
    customDirectory: path.join(portableDataDirectory(), 'locales'),
    onWarning: (message) => torService.recordLog('warn', message),
  });

  ipcMain.handle('launcher:bootstrap', () => {
    const settings = readSettings();
    const nearbyBundles = torService.discoverNearbyBundles(launcherDirectory()).map((bundle) => bundle.root);
    return {
      settings,
      status: torService.status,
      socksPort: DEFAULT_SOCKS_PORT,
      nearbyBundles,
      launcherDirectory: launcherDirectory(),
      locales: locales.map(({ code, name, custom, strings }) => ({ code, name, custom, strings })),
    };
  });

  ipcMain.handle('launcher:choose-bundle', async () => {
    const selection = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose extracted Tor Expert Bundle folder',
      properties: ['openDirectory'],
    });
    if (selection.canceled || !selection.filePaths[0]) return null;
    const bundle = torService.validateBundlePath(selection.filePaths[0]);
    return bundle.root;
  });

  ipcMain.handle('tor:start', async (_event, input) => {
    const settings = cleanInput(input);
    try {
      const result = await torService.start(settings);
      saveSettings({ ...readSettings(), ...settings, bundlePath: result.bundle.root });
      return result;
    } catch (error) {
      torService.recordLog('error', `Could not start Tor: ${error.message}`);
      throw error;
    }
  });

  ipcMain.handle('launcher:set-language', (_event, code) => {
    const language = String(code || '').toLowerCase();
    if (!locales.some((locale) => locale.code === language)) throw new Error('Selected language is unavailable.');
    saveSettings({ ...readSettings(), language });
    return { language };
  });

  ipcMain.handle('launcher:get-report', () => torService.getDiagnosticReport());
  ipcMain.handle('launcher:copy-report', () => {
    const report = torService.getDiagnosticReport();
    clipboard.writeText(report);
    return { copied: true, length: report.length };
  });
  ipcMain.handle('launcher:save-report', async () => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save diagnostic report',
      defaultPath: `tor-bridge-diagnostic-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`,
      filters: [{ name: 'Text report', extensions: ['txt'] }],
    });
    if (result.canceled || !result.filePath) return null;
    fs.writeFileSync(result.filePath, torService.getDiagnosticReport(), { encoding: 'utf8', mode: 0o600 });
    return result.filePath;
  });

  ipcMain.handle('tor:stop', () => torService.stop());
  ipcMain.handle('tor:probe', () => torService.probe());
  ipcMain.handle('tor:new-circuit', () => torService.requestNewCircuit());
  ipcMain.handle('tor:exit-relay-stats', (_event, input) => torService.fetchExitRelayStats({ force: Boolean(input?.force) }));
  ipcMain.handle('tor:restart', async (_event, input) => {
    const settings = cleanInput(input);
    const result = await torService.restart(settings);
    saveSettings({ ...readSettings(), ...settings, bundlePath: result.bundle.root });
    return result;
  });
  ipcMain.handle('tor:apply-exit-country', async (_event, input) => {
    const settings = cleanInput(input);
    if (settings.mode !== 'static') throw new Error('Exit country selection is available only in static mode.');
    const result = await torService.restart(settings);
    saveSettings({ ...readSettings(), ...settings, bundlePath: result.bundle.root });
    return result;
  });
  ipcMain.handle('tor:status', () => torService.status);

  ipcMain.handle('launcher:open-external', async (_event, url) => {
    const allowed = new Set([
      'https://bridges.torproject.org/',
      'https://gettor.torproject.org/',
      'https://support.torproject.org/',
      'https://www.torproject.org/download/tor/',
    ]);
    if (!allowed.has(url)) throw new Error('This external address is not allowed.');
    await shell.openExternal(url);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', (event) => {
  // stop() is async: hold the quit until Tor has actually exited, otherwise
  // quitting the window can orphan tor.exe holding the local ports.
  if (quitStopRequested || !torService || torService.lifecycleState === 'stopped') return;
  event.preventDefault();
  quitStopRequested = true;
  torService.stop().catch(() => {}).finally(() => app.quit());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
