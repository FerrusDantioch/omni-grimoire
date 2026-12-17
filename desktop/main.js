/* Omni-Grimoire — © 2026 Ferrus Dantioch
   Licence : Creative Commons BY-NC-ND 4.0 (texte complet dans le fichier LICENSE)
   https://creativecommons.org/licenses/by-nc-nd/4.0/ */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  Menu,
  protocol,
  session,
  ipcMain,
  dialog,
  shell,
} = require('electron');
const { createDesktopStore, resolveDataDir } = require('./storage-store');
const {
  SHORTCUT_FILENAME,
  APP_USER_MODEL_ID,
  resolveShortcutSpec,
} = require('./shortcut-helper');

const DESKTOP_ROOT = __dirname;
const PACKAGED_APP_DIR = path.join(DESKTOP_ROOT, 'app');
const WWW_APP_DIR = path.resolve(DESKTOP_ROOT, '..', 'www');
const DIST_APP_DIR = path.resolve(DESKTOP_ROOT, '..', 'dist');

const APP_BASE_DIR = fs.existsSync(path.join(PACKAGED_APP_DIR, 'index.html'))
  ? PACKAGED_APP_DIR
  : fs.existsSync(path.join(WWW_APP_DIR, 'index.html'))
    ? WWW_APP_DIR
    : DIST_APP_DIR;

const APP_ORIGIN = 'app://omni-grimoire';
const APP_URL = `${APP_ORIGIN}/`;
const PRELOAD_PATH = path.join(DESKTOP_ROOT, 'preload.js');
const ICON_ICO = path.join(DESKTOP_ROOT, 'assets', 'icon.ico');
const ICON_PNG = path.join(DESKTOP_ROOT, 'assets', 'icon.png');

const MAX_IMPORT_BYTES = 250 * 1024 * 1024;
const ALLOWED_EXTERNAL_URLS = new Set([
  'https://creativecommons.org/licenses/by-nc-nd/4.0/deed.fr',
  'https://ferrusdantioch.github.io/omni-systeme/',
  'mailto:omni-systeme.choking513@passmail.net',
  'mailto:omni-systeme.choking513@passmail.net?subject=Retour%20sur%20Omni-Grimoire',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

const isSmokeTest = !app.isPackaged && process.env.OMNI_GRIMOIRE_SMOKE_TEST === '1';
const blockedExternalRequests = [];
const rendererErrors = [];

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

app.setAppUserModelId(APP_USER_MODEL_ID);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const DATA_DIR = resolveDataDir(app.getPath('appData'));
app.setPath('userData', path.dirname(DATA_DIR));

let mainWindow = null;
let store = null;

function resolveAppIcon() {
  if (fs.existsSync(ICON_ICO)) return ICON_ICO;
  if (fs.existsSync(ICON_PNG)) return ICON_PNG;
  return undefined;
}

function registerLocalAppProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'omni-grimoire') {
        return new Response('Forbidden', { status: 403 });
      }
      let rel = decodeURIComponent(url.pathname || '/').replace(/^\/+/, '');
      if (!rel) rel = 'index.html';

      let target = path.resolve(APP_BASE_DIR, rel);
      if (target !== APP_BASE_DIR && !target.startsWith(APP_BASE_DIR + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        target = path.join(target, 'index.html');
      }
      if (!fs.existsSync(target)) {
        return new Response('Not found', { status: 404 });
      }

      const ext = path.extname(target).toLowerCase();
      const body = await fs.promises.readFile(target);
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response('Internal Error', { status: 500 });
    }
  });
}

function configureNetworkLockdown() {
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const url = String(details.url || '');
    const allowed =
      url === APP_ORIGIN ||
      url.startsWith(`${APP_ORIGIN}/`) ||
      url.startsWith(`blob:${APP_ORIGIN}/`) ||
      url.startsWith('data:') ||
      (!app.isPackaged && url.startsWith('devtools://'));

    if (!allowed) {
      blockedExternalRequests.push(url);
    }
    callback({ cancel: !allowed });
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  session.defaultSession.setPermissionCheckHandler(() => false);

  session.defaultSession.on('will-download', (event, item) => {
    const url = String(item.getURL() || '');
    if (!url.startsWith(`blob:${APP_ORIGIN}/`) && !url.startsWith('data:')) {
      event.preventDefault();
      return;
    }
    const name = path.basename(item.getFilename() || 'omni-grimoire-export');
    item.setSaveDialogOptions({
      defaultPath: path.join(app.getPath('documents'), name),
    });
  });
}

function buildAppMenu() {
  const sendToWindow = (channel, arg) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, arg);
    }
  };

  return Menu.buildFromTemplate([
    {
      label: 'Fichier',
      submenu: [
        {
          label: 'Exporter une sauvegarde JSON (légère)…',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendToWindow('ui:export-backup', false),
        },
        {
          label: 'Exporter une sauvegarde JSON (complète)…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => sendToWindow('ui:export-backup', true),
        },
        {
          label: 'Importer une sauvegarde JSON…',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendToWindow('ui:import-backup'),
        },
        { type: 'separator' },
        {
          label: 'Ouvrir le dossier de données',
          click: () => {
            if (store) {
              shell.openPath(store.dataDir).catch(() => {});
            }
          },
        },
        {
          label: 'Créer un raccourci sur le Bureau',
          click: () => sendToWindow('ui:create-shortcut'),
        },
        { type: 'separator' },
        { label: 'Quitter', accelerator: 'Alt+F4', role: 'quit' },
      ],
    },
    {
      label: 'Édition',
      submenu: [
        { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', role: 'undo' },
        { label: 'Rétablir', accelerator: 'CmdOrCtrl+Y', role: 'redo' },
        { type: 'separator' },
        { label: 'Couper', accelerator: 'CmdOrCtrl+X', role: 'cut' },
        { label: 'Copier', accelerator: 'CmdOrCtrl+C', role: 'copy' },
        { label: 'Coller', accelerator: 'CmdOrCtrl+V', role: 'paste' },
        { label: 'Tout sélectionner', accelerator: 'CmdOrCtrl+A', role: 'selectAll' },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        { label: 'Zoom avant', role: 'zoomIn' },
        { label: 'Zoom arrière', role: 'zoomOut' },
        { label: 'Taille réelle', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Plein écran', role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Aide',
      submenu: [
        {
          label: 'À propos d’Omni-Grimoire',
          click: () => sendToWindow('ui:open-about'),
        },
      ],
    },
  ]);
}

function createDesktopShortcutNative() {
  if (process.platform !== 'win32') {
    throw new Error('La création de raccourci Bureau .lnk est réservée à Windows.');
  }

  const shortcutPath = path.join(app.getPath('desktop'), SHORTCUT_FILENAME);
  const spec = resolveShortcutSpec({
    desktopRoot: DESKTOP_ROOT,
    isPackaged: app.isPackaged,
    execPath: process.execPath,
  });
  const operation = fs.existsSync(shortcutPath) ? 'replace' : 'create';
  const written = shell.writeShortcutLink(shortcutPath, operation, {
    target: spec.targetPath,
    args: spec.arguments || undefined,
    cwd: spec.workingDirectory,
    description: spec.description,
    icon: spec.iconPath || undefined,
    iconIndex: 0,
    appUserModelId: APP_USER_MODEL_ID,
  });

  if (!written) {
    throw new Error('Windows a refusé l’écriture du raccourci sur le Bureau.');
  }

  return {
    ok: true,
    shortcutPath,
    targetPath: spec.targetPath,
    workingDirectory: spec.workingDirectory,
    iconPath: spec.iconPath,
    mode: spec.mode,
  };
}

function registerIpcHandlers() {
  ipcMain.on('storage:get-theme-sync', (event) => {
    event.returnValue = store.getSetting('theme') || 'omni-systeme';
  });

  ipcMain.handle('storage:get-info', () => ({
    dataDir: store.dataDir,
    storePath: store.storePath,
  }));

  ipcMain.handle('storage:get-all', (_event, payload = {}) => {
    return store.getAll(String(payload.store || ''));
  });

  ipcMain.handle('storage:get-one', (_event, payload = {}) => {
    return store.getOne(String(payload.store || ''), String(payload.id || ''));
  });

  ipcMain.handle('storage:put', (_event, payload = {}) => {
    return store.put(String(payload.store || ''), payload.row);
  });

  ipcMain.handle('storage:put-many', (_event, payload = {}) => {
    return store.putMany(String(payload.store || ''), payload.rows);
  });

  ipcMain.handle('storage:remove', (_event, payload = {}) => {
    return store.remove(String(payload.store || ''), String(payload.id || ''));
  });

  ipcMain.handle('storage:clear-store', (_event, payload = {}) => {
    return store.clearStore(String(payload.store || ''));
  });

  ipcMain.handle('storage:get-setting', (_event, payload = {}) => {
    return store.getSetting(String(payload.key || ''));
  });

  ipcMain.handle('storage:set-setting', (_event, payload = {}) => {
    return store.setSetting(String(payload.key || ''), payload.value);
  });

  ipcMain.handle('storage:get-all-settings', () => {
    return store.getAllSettings();
  });

  ipcMain.handle('storage:trim-rolls', (_event, payload = {}) => {
    return store.trimRolls(Number(payload.keep) || 200);
  });

  ipcMain.handle('storage:put-blob', (_event, payload = {}) => {
    return store.putBlob(
      String(payload.store || ''),
      String(payload.id || ''),
      payload.bytes,
      payload.mime
    );
  });

  ipcMain.handle('storage:read-blob', (_event, payload = {}) => {
    return store.readBlob(String(payload.file || ''));
  });

  ipcMain.handle('storage:delete-blob', (_event, payload = {}) => {
    return store.deleteBlob(String(payload.file || ''));
  });

  ipcMain.handle('storage:get-usage', () => {
    return store.getUsage();
  });

  ipcMain.handle('storage:wipe-all', () => {
    return store.wipeAll();
  });

  ipcMain.handle('backup:export-json', async (_event, payload = {}) => {
    const jsonText = typeof payload.jsonText === 'string' ? payload.jsonText : '';
    const defaultName =
      typeof payload.defaultFileName === 'string' && payload.defaultFileName.trim()
        ? path.basename(payload.defaultFileName.trim())
        : 'omni-grimoire-sauvegarde.json';

    const saveRes = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Exporter la sauvegarde Omni-Grimoire',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: [{ name: 'Sauvegarde JSON', extensions: ['json'] }],
    });

    if (saveRes.canceled || !saveRes.filePath) {
      return { ok: false, canceled: true };
    }

    fs.writeFileSync(saveRes.filePath, jsonText, 'utf8');
    return { ok: true, canceled: false, location: saveRes.filePath };
  });

  ipcMain.handle('backup:import-json', async () => {
    const openRes = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Importer une sauvegarde Omni-Grimoire',
      defaultPath: app.getPath('documents'),
      properties: ['openFile'],
      filters: [{ name: 'Sauvegarde JSON', extensions: ['json'] }],
    });

    if (openRes.canceled || !openRes.filePaths || openRes.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }

    const filePath = openRes.filePaths[0];
    const stat = fs.statSync(filePath);
    if (stat.size > MAX_IMPORT_BYTES) {
      throw new Error('Le fichier sélectionné dépasse 250 Mo.');
    }

    const content = fs.readFileSync(filePath, 'utf8');
    return { ok: true, canceled: false, content, location: filePath };
  });

  ipcMain.handle('external:open', async (_event, url) => {
    if (typeof url !== 'string' || !ALLOWED_EXTERNAL_URLS.has(url)) {
      throw new Error('Adresse externe non autorisée.');
    }
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('data-dir:open', async () => {
    await shell.openPath(store.dataDir);
    return true;
  });

  ipcMain.handle('shortcut:create-desktop', () => {
    return createDesktopShortcutNative();
  });
}

function createMainWindow() {
  const savedBounds = store.getWindowState();
  mainWindow = new BrowserWindow({
    width: savedBounds ? savedBounds.width : 1180,
    height: savedBounds ? savedBounds.height : 840,
    x: savedBounds && Number.isFinite(savedBounds.x) ? savedBounds.x : undefined,
    y: savedBounds && Number.isFinite(savedBounds.y) ? savedBounds.y : undefined,
    minWidth: 380,
    minHeight: 560,
    show: !isSmokeTest,
    backgroundColor: '#14111d',
    title: 'Omni-Grimoire',
    icon: resolveAppIcon(),
    autoHideMenuBar: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!String(targetUrl || '').startsWith(APP_URL)) {
      event.preventDefault();
    }
  });

  if (isSmokeTest) {
    mainWindow.webContents.on('console-message', (details, legacyLevel, legacyMessage) => {
      const isError =
        details?.level === 'error' ||
        (typeof details?.level === 'number' && details.level >= 3) ||
        (typeof legacyLevel === 'number' && legacyLevel >= 3);
      const message =
        typeof details?.message === 'string'
          ? details.message
          : typeof legacyMessage === 'string'
            ? legacyMessage
            : '';
      if (isError && message) {
        rendererErrors.push(message);
      }
    });
  }

  mainWindow.on('close', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isMinimized() && !mainWindow.isMaximized()) {
      store.saveWindowState(mainWindow.getBounds());
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(APP_URL);
}

async function runSmokeProbe() {
  try {
    const uiProbe = await mainWindow.webContents.executeJavaScript(`(async () => {
      const deadline = Date.now() + 8000;
      while (!document.querySelector('.topbar') && Date.now() < deadline) {
        await new Promise((ok) => setTimeout(ok, 50));
      }
      const swRegs = 'serviceWorker' in navigator
        ? await navigator.serviceWorker.getRegistrations().catch(() => [])
        : [];

      // Créer une fiche personnage depuis l'UI pour vérifier la persistance atomique
      const newBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        /Nouvelle fiche|Nouveau/i.test(b.textContent || '')
      );
      if (newBtn) {
        newBtn.click();
        await new Promise((ok) => setTimeout(ok, 150));
        const tplBtn = document.querySelector('.template-card');
        if (tplBtn) tplBtn.click();
        await new Promise((ok) => setTimeout(ok, 300));
      }

      // Aller dans Réglages
      const settingsBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        /Réglages/i.test(b.textContent || '')
      );
      if (settingsBtn) {
        settingsBtn.click();
        await new Promise((ok) => setTimeout(ok, 250));
      }

      const shortcutBtn = document.querySelector('[data-action="create-desktop-shortcut"]');
      const bodyText = (document.body.innerText || '').toLowerCase();
      const hasForbiddenBrowserText =
        bodyText.includes('dans le navigateur') ||
        bodyText.includes('sur le navigateur') ||
        bodyText.includes('de ton navigateur');

      const storageInfo = window.omniDesktop?.storage?.getInfo
        ? await window.omniDesktop.storage.getInfo()
        : null;

      return {
        title: document.title,
        theme: document.documentElement.dataset.theme,
        isolated: typeof require === 'undefined' && typeof process === 'undefined',
        hasDesktopBridge: Boolean(window.omniDesktop && window.omniDesktop.isDesktop === true),
        hasShortcutApi: Boolean(
          window.omniDesktop && typeof window.omniDesktop.createDesktopShortcut === 'function'
        ),
        swCount: swRegs.length,
        shortcutButtonVisible: Boolean(shortcutBtn && !shortcutBtn.hidden),
        hasForbiddenBrowserText,
        storageInfo,
      };
    })()`);

    // Attendre que la fiche créée soit bien persistée dans omni-grimoire-store.json
    const deadline = Date.now() + 4000;
    let savedRaw = null;
    while (Date.now() < deadline) {
      if (fs.existsSync(store.storePath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(store.storePath, 'utf8'));
          if (parsed?.stores?.characters && Object.keys(parsed.stores.characters).length > 0) {
            savedRaw = parsed;
            break;
          }
        } catch {
          /* réessayer */
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    const tmpResiduals = fs.existsSync(store.dataDir)
      ? fs.readdirSync(store.dataDir).filter((f) => f.endsWith('.tmp'))
      : [];

    const preProbeBlocked = [...blockedExternalRequests];
    const preProbeErrors = [...rendererErrors];

    // Vérification active du verrouillage réseau (CSP + webRequest.onBeforeRequest)
    const networkProbe = await mainWindow.webContents.executeJavaScript(`(async () => {
      let cspBlocked = false;
      const onViolation = (e) => {
        if ((e.blockedURI || '').startsWith('https://example.com')) {
          cspBlocked = true;
        }
      };
      document.addEventListener('securitypolicyviolation', onViolation);
      try {
        await fetch('https://example.com/');
        return { blocked: false, cspBlocked };
      } catch {
        await new Promise((ok) => setTimeout(ok, 50));
        return { blocked: true, cspBlocked };
      } finally {
        document.removeEventListener('securitypolicyviolation', onViolation);
      }
    })()`);

    const ok =
      uiProbe.isolated === true &&
      uiProbe.hasDesktopBridge === true &&
      uiProbe.hasShortcutApi === true &&
      uiProbe.theme === 'omni-systeme' &&
      uiProbe.swCount === 0 &&
      uiProbe.shortcutButtonVisible === true &&
      uiProbe.hasForbiddenBrowserText === false &&
      Boolean(savedRaw && Object.keys(savedRaw.stores.characters).length > 0) &&
      tmpResiduals.length === 0 &&
      preProbeBlocked.length === 0 &&
      preProbeErrors.length === 0 &&
      networkProbe.blocked === true &&
      (networkProbe.cspBlocked || blockedExternalRequests.some((u) => u.startsWith('https://example.com')));

    console.log(
      JSON.stringify({
        ok,
        uiProbe,
        storePath: store.storePath,
        characterCount: savedRaw ? Object.keys(savedRaw.stores.characters).length : 0,
        tmpResiduals,
        networkProbe,
        preProbeBlocked,
        preProbeErrors,
      })
    );
    app.exit(ok ? 0 : 1);
  } catch (error) {
    console.error('Échec du smoke test desktop :', error);
    app.exit(1);
  }
}

const gotSingleInstanceLock = isSmokeTest ? true : app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady()
    .then(() => {
      if (!fs.existsSync(path.join(APP_BASE_DIR, 'index.html'))) {
        throw new Error(`Socle web introuvable dans ${APP_BASE_DIR}. Lance d'abord npm.cmd run web:prepare.`);
      }
      store = createDesktopStore(DATA_DIR);
      registerLocalAppProtocol();
      configureNetworkLockdown();
      Menu.setApplicationMenu(buildAppMenu());
      registerIpcHandlers();
      createMainWindow();

      if (isSmokeTest && mainWindow) {
        mainWindow.webContents.once('did-finish-load', () => {
          runSmokeProbe();
        });
      }
    })
    .catch((error) => {
      console.error('Erreur au démarrage d’Omni-Grimoire desktop :', error);
      app.exit(1);
    });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
