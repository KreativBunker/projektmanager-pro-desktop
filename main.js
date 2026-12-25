const { app, BrowserWindow, Menu, shell, dialog, ipcMain, Notification, Tray, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { net } = require('electron');
const store = require('./store');
const credentialsModule = require('./credentials');
const threecx = require('./threecx');
const siteView = require('./site-view');
const theme = require('./theme');
const { downloadDir } = require('./downloads');
const { openExternal } = require('./external');
const { isFromSite, handleFromSite, handleFromWindows, lockLocalWindow } = require('./ipc-guard');
const { normalizeUrl, isSiteUrl, isValidSiteUrl } = require('./lib/urls');
const { resolveFolder, resolveRelativeFolder } = require('./lib/project-paths');
const { visibleBounds } = require('./lib/window-bounds');
const { pickSettings } = require('./lib/settings');
const { judgeResponse, probeUrls } = require('./lib/connection');

let mainWindow = null;   // Hauptfenster (Tab-Leiste, shell.html)
let setupWindow = null;
let configWindow = null;
let tray = null;
let activeTab = 'site';  // 'site' | 'phone'
let isQuitting = false;

// Layout des Hauptfensters: Tab-Leiste oben (nur bei aktivierter 3CX-Integration),
// darunter die aktive Ansicht. Muss zu den CSS-Werten in shell.html passen.
const TAB_BAR_HEIGHT = 40;
const PHONE_BANNER_HEIGHT = 36;

app.on('before-quit', () => { isQuitting = true; });

// ── App Lifecycle ─────────────────────────────────────────────

// Check for --site-url=<url> command-line argument to pre-fill the setup wizard.
function getLaunchSiteUrl() {
  const prefix = '--site-url=';
  const arg = process.argv.find(a => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : '';
}

// Register custom URL scheme so that pmp://open-nas?path=... links from the
// web UI open the matching folder in the OS file explorer.
const PMP_PROTOCOL = 'pmp';
if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PMP_PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient(PMP_PROTOCOL);
}

// Ensure a single instance so protocol activation on Windows/Linux is forwarded
// to the existing window rather than starting a second app instance.
const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    showApp();
    const url = argv.find((a) => typeof a === 'string' && a.startsWith(PMP_PROTOCOL + '://'));
    if (url) handlePmpUrl(url);
  });
}

// macOS-style protocol activation.
app.on('open-url', (event, url) => {
  event.preventDefault();
  handlePmpUrl(url);
});

function handlePmpUrl(rawUrl) {
  if (!app.isReady()) { // macOS meldet Links schon vor dem Start
    app.whenReady().then(() => handlePmpUrl(rawUrl));
    return;
  }
  let url;
  try { url = new URL(rawUrl); } catch (_) { return; }
  if (url.protocol !== PMP_PROTOCOL + ':') return;
  const action = url.hostname || url.pathname.replace(/^\/+/, '').split('/')[0] || '';
  const relative = url.searchParams.get('path') || '';
  if (action !== 'open-nas' || !relative) return;
  // Der Link kann von jeder Webseite stammen: nur Ordner unterhalb des
  // Synology-Drive-Ordners, alles andere mit Meldung ablehnen.
  openProjectFolder(resolveRelativeFolder(store.get('synologyDrivePath'), relative)).then((error) => {
    if (error) showFolderError(error);
  });
}

// ── Projektordner (Synology Drive) ────────────────────────────

let folderDialogOpen = false;

// Ergebnis der Pfadprüfung öffnen. Liefert '' oder den Fehlertext.
async function openProjectFolder(result) {
  if (result.ok) return shell.openPath(result.path);
  console.warn('[ordner] Nicht geöffnet:', result.code);
  if (result.code === 'no-base') askForProjectFolder();
  return result.message;
}

function showFolderError(message) {
  if (folderDialogOpen) return;
  folderDialogOpen = true;
  showMessage({ type: 'warning', title: 'Ordner öffnen', message: 'Der Ordner konnte nicht geöffnet werden.', detail: message })
    .finally(() => { folderDialogOpen = false; });
}

function askForProjectFolder() {
  if (folderDialogOpen) return;
  folderDialogOpen = true;
  showMessage({
    type: 'info',
    title: 'Ordner öffnen',
    message: 'Es ist noch kein Synology-Drive-Ordner eingestellt.',
    detail: 'Wählen Sie in den Einstellungen den Ordner auf diesem Computer, in dem die Projektordner liegen.',
    buttons: ['Einstellungen öffnen', 'Abbrechen'],
    defaultId: 0,
    cancelId: 1
  }).then(({ response }) => { if (response === 0) openConfigWindow(); })
    .finally(() => { folderDialogOpen = false; });
}

function showMessage(options) {
  const win = [mainWindow, setupWindow].find((w) => w && !w.isDestroyed() && w.isVisible());
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
}

app.whenReady().then(() => {
  if (!gotSingleLock) return;
  setupAutoStart();
  showApp();
  reportConfigProblem();

  checkForUpdates();

  // Handle protocol URL from cold-start argv (Windows/Linux).
  const startupUrl = process.argv.find((a) => typeof a === 'string' && a.startsWith(PMP_PROTOCOL + '://'));
  if (startupUrl) handlePmpUrl(startupUrl);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => showApp());

// Fenster zeigen und bei Bedarf neu anlegen – unabhängig davon, ob im
// Hintergrund noch Hilfsfenster (z. B. Anrufer-Popup) offen sind.
function showApp() {
  if (!app.isReady()) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  const config = store.load();
  if (!config.setupCompleted || !config.siteUrl) openSetupWizard();
  else createMainWindow();
}

function reportConfigProblem() {
  const problem = store.takeProblem();
  if (!problem) return;
  showMessage({
    type: 'warning',
    title: 'Einstellungen',
    message: 'Die Einstellungsdatei war beschädigt.',
    detail: problem === 'restored'
      ? 'Die letzte gesicherte Fassung wurde wiederhergestellt. Bitte prüfen Sie kurz die Einstellungen.'
      : 'Es war keine Sicherung vorhanden. Bitte richten Sie die App neu ein.'
  });
}

// ── Setup Wizard ──────────────────────────────────────────────

function openSetupWizard() {
  if (setupWindow) {
    setupWindow.focus();
    return;
  }

  setupWindow = new BrowserWindow({
    width: 520,
    height: 720,
    resizable: false,
    maximizable: false,
    title: 'Setup – ProjektManager Pro',
    icon: getIconPath(),
    backgroundColor: theme.colors().background,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'settings-preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    show: false
  });
  lockLocalWindow(setupWindow);

  setupWindow.once('ready-to-show', () => setupWindow.show());
  setupWindow.loadFile(path.join(__dirname, 'setup.html'));
  setupWindow.setMenuBarVisibility(false);

  setupWindow.on('closed', () => {
    setupWindow = null;
    // If setup wasn't completed and no main window, quit
    const config = store.load();
    if (!config.setupCompleted && !mainWindow) {
      app.quit();
    }
  });
}

// ── Main Window ───────────────────────────────────────────────

function createMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  const bounds = visibleBounds(store.get('windowBounds'), screen.getAllDisplays().map((d) => d.workArea));

  // Das Hauptfenster selbst zeigt nur die Tab-Leiste (shell.html). Die Inhalte
  // (ProjektManager-Website und 3CX-Web-Client) sind eingebettete Ansichten,
  // die darunter angeordnet und per Tab umgeschaltet werden.
  mainWindow = new BrowserWindow({
    ...bounds,
    title: 'ProjektManager Pro',
    icon: getIconPath(),
    backgroundColor: theme.colors().background,
    webPreferences: {
      preload: path.join(__dirname, 'shell-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Die Tab-Leiste spielt den Benachrichtigungston ab (ohne Klick davor).
      autoplayPolicy: 'no-user-gesture-required'
    },
    show: false
  });
  lockLocalWindow(mainWindow);

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadFile(path.join(__dirname, 'shell.html'));

  siteView.init({
    getMainWindow: () => mainWindow,
    getIconPath,
    onPmpUrl: handlePmpUrl,
    onTitle: (title) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(title || 'ProjektManager Pro'); },
    onStateChange: () => { layoutViews(); sendShellState(); },
  });
  siteView.create(mainWindow);

  // Fensterposition erst speichern, wenn das Verschieben/Ziehen vorbei ist.
  let boundsTimer = null;
  const storeBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = null;
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized() && !mainWindow.isMaximized() && !mainWindow.isFullScreen()) {
      store.set('windowBounds', mainWindow.getBounds());
    }
  };
  const saveBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(storeBounds, 500);
  };
  mainWindow.on('resize', () => { saveBounds(); layoutViews(); });
  mainWindow.on('move', saveBounds);
  mainWindow.on('maximize', layoutViews);
  mainWindow.on('unmaximize', layoutViews);
  mainWindow.on('enter-full-screen', layoutViews);
  mainWindow.on('leave-full-screen', layoutViews);

  // Bei aktiver 3CX-Integration wird das Fenster beim Schließen nur versteckt,
  // damit der Web-Client (und damit die Anruferkennung) im Hintergrund
  // weiterläuft. Beenden über Menü/Tray. Ohne 3CX bleibt das alte Verhalten.
  mainWindow.on('close', (e) => {
    if (boundsTimer) storeBounds();
    if (!isQuitting && threecx.isEnabled()) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
    siteView.onMainWindowClosed();
    threecx.onMainWindowClosed();
  });

  buildMenu();
  createTray();

  // 3CX-Integration initialisieren (eingebetteter Web-Client als zweiter Tab
  // + Anrufer-Popup + Verbindungs-Monitor).
  threecx.init({
    getIconPath,
    openInMainWindow,
    getMainWindow: () => mainWindow,
    onStatusChange: onPhoneStatusChange,
    notify: showSystemNotification,
    onDraftsChange: updateTrayMenu,
    getSettingsWindows: settingsWindows,
  });

  if (activeTab === 'phone' && !threecx.isEnabled()) activeTab = 'site';
  layoutViews();
  sendShellState();
}

// ── Tabs / Layout ─────────────────────────────────────────────

function isTabBarVisible() {
  return threecx.isEnabled();
}

// Ordnet die eingebetteten Ansichten unterhalb der Tab-Leiste an und blendet
// die jeweils inaktive aus (sie läuft im Hintergrund weiter).
function layoutViews() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { width, height } = mainWindow.getContentBounds();
  const top = isTabBarVisible() ? TAB_BAR_HEIGHT : 0;
  const area = { x: 0, y: top, width: Math.max(0, width), height: Math.max(0, height - top) };

  const view = siteView.getView();
  if (view) {
    try {
      view.setBounds(area);
      // Bei Ladefehlern bleibt die Ansicht verborgen; darunter zeigt die
      // Tab-Leiste (shell.html) den Hinweis mit „Erneut versuchen“.
      view.setVisible(activeTab === 'site' && !siteView.getState().failed);
    } catch (_) {}
  }
  threecx.layoutPhoneView(area, activeTab === 'phone', PHONE_BANNER_HEIGHT);
}

function selectTab(tab) {
  if (tab !== 'site' && tab !== 'phone') return;
  if (tab === 'phone' && !threecx.isEnabled()) tab = 'site';
  activeTab = tab;
  layoutViews();
  sendShellState();
  // Fokus in die aktive Ansicht, damit Tastatur/Menürollen (Kopieren, Neu
  // laden, Zoom) dort wirken.
  if (tab === 'site' && siteView.getWebContents() && !siteView.getState().failed) siteView.getWebContents().focus();
  if (tab === 'phone') threecx.focusPhone();
  updateTrayMenu();
}

function showPhoneTab() {
  if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  selectTab('phone');
}

function getShellState() {
  return {
    activeTab,
    tabBarVisible: isTabBarVisible(),
    status: threecx.getStatus(),
    site: siteView.getState(),
  };
}

function sendShellState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try { mainWindow.webContents.send('shell:state', getShellState()); } catch (_) {}
}

function onPhoneStatusChange() {
  sendShellState();
  updateTrayMenu();
}

// webContents der gerade sichtbaren Ansicht (für Menüaktionen wie Neu laden).
function activeWebContents() {
  if (activeTab === 'phone') {
    const wc = threecx.getPhoneWebContents();
    if (wc) return wc;
  }
  return siteView.getWebContents();
}

function reloadActive(ignoreCache) {
  if (activeTab === 'site' && siteView.getState().failed) return siteView.retry();
  const wc = activeWebContents();
  if (wc) ignoreCache ? wc.reloadIgnoringCache() : wc.reload();
}

// Navigiert die ProjektManager-Ansicht zur übergebenen URL (z. B. Kunde/Projekt
// aus dem Anrufer-Popup) und bringt das Fenster in den Vordergrund.
function openInMainWindow(url) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }
  if (!mainWindow) return;
  if (!isSiteUrl(url, store.get('siteUrl'))) { openExternal(url); return; }
  siteView.loadUrl(url);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  selectTab('site');
}

// ── Config Window ─────────────────────────────────────────────

function openConfigWindow() {
  if (configWindow) {
    configWindow.focus();
    return;
  }

  configWindow = new BrowserWindow({
    width: 520,
    height: 860,
    resizable: true,
    title: 'Einstellungen – ProjektManager Pro',
    icon: getIconPath(),
    parent: mainWindow,
    modal: !!mainWindow,
    backgroundColor: theme.colors().background,
    webPreferences: {
      preload: path.join(__dirname, 'settings-preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  lockLocalWindow(configWindow);

  configWindow.loadFile(path.join(__dirname, 'config.html'));
  configWindow.setMenuBarVisibility(false);

  configWindow.on('closed', () => {
    configWindow = null;
  });
}

// ── System Tray ───────────────────────────────────────────────

function createTray() {
  if (tray) return;

  const iconPath = getIconPath();
  if (!fs.existsSync(iconPath)) return;

  try {
    const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip('ProjektManager Pro');
    tray.on('click', () => showApp());
    updateTrayMenu();
  } catch (_) {
    // Tray creation can fail on some Linux DEs
  }
}

// Baut das Kontextmenü des Tray-Icons (inkl. 3CX-Telefon-Tab und -Status).
function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const threecxEnabled = threecx.isEnabled();
  const items = [
    {
      label: 'ProjektManager öffnen',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); selectTab('site'); }
        else createMainWindow();
      }
    },
  ];
  if (threecxEnabled) {
    const st = threecx.getStatus();
    items.push({ type: 'separator' });
    items.push({ label: 'Telefon (3CX) anzeigen', click: () => showPhoneTab() });
    items.push({ label: `Telefonanlage: ${st.label}`, enabled: false });
    const drafts = threecx.getDraftCount();
    if (drafts) items.push({ label: `Offene Anrufnotizen (${drafts})…`, click: () => threecx.showDrafts() });
    if (st.state === 'offline' || st.state === 'error' || st.state === 'login') {
      items.push({ label: 'Telefon neu verbinden', click: () => threecx.reconnect() });
    }
    try {
      tray.setToolTip(st.state === 'online' ? 'ProjektManager Pro' : `ProjektManager Pro – Telefonanlage: ${st.label}`);
    } catch (_) {}
  }
  items.push({ type: 'separator' });
  items.push({ label: 'Einstellungen…', click: () => openConfigWindow() });
  items.push({ role: 'quit', label: 'Beenden' });
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

// ── Menu ──────────────────────────────────────────────────────

function buildMenu() {
  const isMac = process.platform === 'darwin';

  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about', label: 'Über ProjektManager Pro' },
        { type: 'separator' },
        {
          label: 'Einstellungen…',
          accelerator: 'CmdOrCtrl+,',
          click: () => openConfigWindow()
        },
        { type: 'separator' },
        {
          label: 'Nach Updates suchen…',
          click: () => checkForUpdates(true)
        },
        { type: 'separator' },
        { role: 'hide', label: 'Ausblenden' },
        { role: 'hideOthers', label: 'Andere ausblenden' },
        { role: 'unhide', label: 'Alle einblenden' },
        { type: 'separator' },
        { role: 'quit', label: 'Beenden' }
      ]
    }] : []),
    {
      label: 'Datei',
      submenu: [
        {
          label: 'Download-Ordner öffnen',
          accelerator: 'CmdOrCtrl+D',
          click: () => { shell.openPath(downloadDir()); }
        },
        { type: 'separator' },
        {
          label: 'Abmelden',
          click: () => siteView.logout()
        },
        { type: 'separator' },
        ...(!isMac ? [
          {
            label: 'Einstellungen…',
            accelerator: 'CmdOrCtrl+,',
            click: () => openConfigWindow()
          },
          { type: 'separator' },
          {
            label: 'Nach Updates suchen…',
            click: () => checkForUpdates(true)
          },
          { type: 'separator' }
        ] : []),
        isMac ? { role: 'close', label: 'Fenster schließen' } : { role: 'quit', label: 'Beenden' }
      ]
    },
    {
      label: 'Bearbeiten',
      submenu: [
        { role: 'undo', label: 'Rückgängig' },
        { role: 'redo', label: 'Wiederholen' },
        { type: 'separator' },
        { role: 'cut', label: 'Ausschneiden' },
        { role: 'copy', label: 'Kopieren' },
        { role: 'paste', label: 'Einfügen' },
        { role: 'selectAll', label: 'Alles auswählen' }
      ]
    },
    {
      label: 'Ansicht',
      submenu: [
        {
          label: 'ProjektManager',
          accelerator: 'CmdOrCtrl+1',
          click: () => selectTab('site')
        },
        {
          label: 'Telefon (3CX)',
          accelerator: 'CmdOrCtrl+2',
          enabled: threecx.isEnabled(),
          click: () => showPhoneTab()
        },
        {
          label: 'Telefon neu verbinden',
          enabled: threecx.isEnabled(),
          click: () => threecx.reconnect()
        },
        { type: 'separator' },
        {
          label: 'Neu laden',
          accelerator: 'CmdOrCtrl+R',
          click: () => reloadActive(false)
        },
        {
          label: 'Erzwungenes Neuladen',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => reloadActive(true)
        },
        {
          label: 'Entwicklerwerkzeuge',
          accelerator: isMac ? 'Alt+Command+I' : 'Ctrl+Shift+I',
          click: () => { const wc = activeWebContents(); if (wc) wc.toggleDevTools(); }
        },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Originalgröße' },
        { role: 'zoomIn', label: 'Vergrößern' },
        { role: 'zoomOut', label: 'Verkleinern' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Vollbild' }
      ]
    },
    {
      label: 'Fenster',
      submenu: [
        { role: 'minimize', label: 'Minimieren' },
        { role: 'zoom', label: 'Maximieren' },
        ...(isMac ? [
          { type: 'separator' },
          { role: 'front', label: 'Alle nach vorne bringen' }
        ] : [
          { role: 'close', label: 'Schließen' }
        ])
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ── Auto-Start ────────────────────────────────────────────────

function setupAutoStart() {
  if (process.platform === 'linux') return; // dort von Electron nicht unterstützt
  const config = store.load();
  app.setLoginItemSettings({
    openAtLogin: !!config.autoStart,
    path: process.execPath
  });
}

// ── Auto-Updater ──────────────────────────────────────────────

let autoUpdaterReady = false;
let manualUpdateCheck = false;
let downloadInitiated = false;
let installingUpdate = false;
let progressWindow = null;
const RELEASES_URL = 'https://github.com/KreativBunker/projektmanager-pro-desktop/releases/latest';

function initAutoUpdater() {
  const { autoUpdater } = require('electron-updater');

  // Auf dem Mac schließt der Updater die Fenster, bevor „before-quit“ kommt.
  // Ohne dieses Signal würde das Fenster bei aktiver 3CX-Integration nur
  // versteckt und der Neustart hängen bleiben.
  if (process.platform === 'darwin') {
    require('electron').autoUpdater.on('before-quit-for-update', () => { isQuitting = true; });
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (info) => {
    const win = mainWindow || setupWindow;
    if (!win) return;
    dialog.showMessageBox(win, {
      type: 'info',
      title: 'Update verfügbar',
      message: `Version ${info.version} ist verfügbar.`,
      detail: 'Möchten Sie das Update jetzt herunterladen?',
      buttons: ['Herunterladen', 'Später'],
      defaultId: 0
    }).then((result) => {
      if (result.response === 0) {
        downloadInitiated = true;
        showDownloadProgress();
        autoUpdater.downloadUpdate().catch((err) => {
          closeDownloadProgress();
          console.error('[auto-updater] Download-Fehler:', err ? err.message : 'Unbekannt');
          const errWin = mainWindow || setupWindow;
          if (errWin) {
            dialog.showMessageBox(errWin, {
              type: 'error',
              title: 'Download-Fehler',
              message: 'Das Update konnte nicht heruntergeladen werden.',
              detail: err ? err.message : 'Bitte prüfen Sie Ihre Internetverbindung.'
            });
          }
          downloadInitiated = false;
        });
      }
    });
  });

  autoUpdater.on('update-not-available', () => {
    if (manualUpdateCheck) {
      const win = mainWindow || setupWindow;
      if (win) {
        dialog.showMessageBox(win, {
          type: 'info',
          title: 'Kein Update',
          message: 'Sie verwenden bereits die neueste Version.'
        });
      }
    }
  });

  autoUpdater.on('download-progress', (progress) => {
    const pct = Math.round(progress.percent || 0);
    console.log(`[auto-updater] Download: ${pct}%`);
    if (progressWindow && !progressWindow.isDestroyed()) {
      progressWindow.webContents.executeJavaScript(
        `document.getElementById('pct').textContent = '${pct}%';` +
        `document.getElementById('bar').style.width = '${pct}%';`
      ).catch(() => {});
      progressWindow.setProgressBar(pct / 100);
    }
    // Also set progress on taskbar (Windows) / dock (macOS)
    const win = mainWindow || setupWindow;
    if (win && !win.isDestroyed()) {
      win.setProgressBar(pct / 100);
    }
  });

  autoUpdater.on('update-downloaded', () => {
    closeDownloadProgress();
    downloadInitiated = false;
    const win = mainWindow || setupWindow;
    if (win && !win.isDestroyed()) {
      win.setProgressBar(-1); // Remove progress bar
    }
    const dlgWin = mainWindow || setupWindow;
    if (!dlgWin) return;
    dialog.showMessageBox(dlgWin, {
      type: 'info',
      title: 'Update bereit',
      message: 'Das Update wurde heruntergeladen.',
      detail: 'Die App wird jetzt neu gestartet, um das Update zu installieren.',
      buttons: ['Jetzt neu starten', 'Später']
    }).then((result) => {
      if (result.response === 0) {
        installingUpdate = true;
        isQuitting = true;
        setImmediate(() => autoUpdater.quitAndInstall(false, true));
      }
    });
  });

  autoUpdater.on('error', (err) => {
    const errMsg = err ? (err.stack || err.message) : 'Unbekannter Fehler';
    if (installingUpdate) { installingUpdate = false; isQuitting = false; }
    console.error('[auto-updater] Fehler:', errMsg);
    closeDownloadProgress();
    const win = mainWindow || setupWindow;
    if (win && !win.isDestroyed()) {
      win.setProgressBar(-1);
    }
    // Show error dialog for manual checks and when a download was in progress
    if (manualUpdateCheck || downloadInitiated) {
      const wasDownloading = downloadInitiated;
      downloadInitiated = false;
      if (win) {
        const is404 = err && (err.statusCode === 404 || /404/.test(err.message));
        const isNetworkError = err && (err.code === 'ENOTFOUND' || err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT' || err.code === 'ERR_INTERNET_DISCONNECTED');
        // Ohne Apple-Zertifikat signierte Versionen kann der Mac nicht selbst ersetzen.
        const isSignatureError = process.platform === 'darwin' && /code signature|codesign|designated requirement/i.test(errMsg);
        let detail;
        if (isSignatureError) {
          detail = 'Diese Version kann sich auf dem Mac nicht selbst aktualisieren. Bitte laden Sie die neue Version von der Download-Seite und ersetzen Sie die App im Ordner „Programme“.';
        } else if (is404) {
          detail = 'Die Update-Informationen konnten auf dem Server nicht gefunden werden. Bitte versuchen Sie es später erneut.';
        } else if (isNetworkError) {
          detail = 'Bitte prüfen Sie Ihre Internetverbindung und versuchen Sie es erneut.';
        } else {
          detail = err ? err.message : 'Bitte prüfen Sie Ihre Internetverbindung.';
        }
        dialog.showMessageBox(win, {
          type: 'error',
          title: 'Update-Fehler',
          message: wasDownloading
            ? 'Das Update konnte nicht heruntergeladen werden.'
            : 'Beim Suchen nach Updates ist ein Fehler aufgetreten.',
          detail,
          buttons: isSignatureError ? ['Download-Seite öffnen', 'Schließen'] : ['OK'],
          defaultId: 0
        }).then(({ response }) => {
          if (isSignatureError && response === 0) openExternal(RELEASES_URL);
        });
      }
    }
  });

  return autoUpdater;
}

function showDownloadProgress() {
  if (progressWindow && !progressWindow.isDestroyed()) {
    progressWindow.focus();
    return;
  }
  const c = theme.colors();
  progressWindow = new BrowserWindow({
    backgroundColor: c.background,
    width: 380,
    height: 140,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    title: 'Update wird heruntergeladen…',
    icon: getIconPath(),
    parent: mainWindow || setupWindow || undefined,
    modal: !!(mainWindow || setupWindow),
    webPreferences: { contextIsolation: true, nodeIntegration: false },
    show: false
  });
  progressWindow.setMenuBarVisibility(false);
  progressWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`
    <!DOCTYPE html><html><head><style>
      body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;margin:0;padding:24px;background:${c.background};color:${c.text};-webkit-app-region:drag;user-select:none}
      .label{font-size:14px;margin-bottom:12px}
      .track{background:${c.track};border-radius:6px;height:12px;overflow:hidden}
      .bar{background:#0073aa;height:100%;width:0%;border-radius:6px;transition:width .3s}
      .pct{font-size:13px;margin-top:8px;text-align:center;color:${c.muted}}
    </style></head><body>
      <div class="label">Update wird heruntergeladen…</div>
      <div class="track"><div id="bar" class="bar"></div></div>
      <div class="pct"><span id="pct">0%</span></div>
    </body></html>
  `)}`);
  progressWindow.once('ready-to-show', () => progressWindow.show());
  progressWindow.on('closed', () => { progressWindow = null; });
}

function closeDownloadProgress() {
  if (progressWindow && !progressWindow.isDestroyed()) {
    progressWindow.close();
  }
  progressWindow = null;
}

function checkForUpdates(manual = false) {
  try {
    const { autoUpdater } = require('electron-updater');

    manualUpdateCheck = manual;

    if (!autoUpdaterReady) {
      initAutoUpdater();
      autoUpdaterReady = true;
    }

    // Error handling is done via the 'error' event in initAutoUpdater()
    autoUpdater.checkForUpdates().catch((err) => {
      console.error('[auto-updater] checkForUpdates Fehler:', err ? err.message : 'Unbekannt');
    });
  } catch (_) {
    // electron-updater not available in dev mode
  }
}

// ── IPC Handlers ──────────────────────────────────────────────

const settingsWindows = () => [configWindow, setupWindow];

handleFromWindows('get-config', settingsWindows, () => ({
  ...store.load(),
  // Vorbelegung des Einrichtungsassistenten (--site-url=…)
  _launchSiteUrl: getLaunchSiteUrl(),
  _platform: process.platform,
}));

handleFromWindows('save-config', settingsWindows, (_event, input) => {
  const config = pickSettings(input);
  if ('siteUrl' in config && !isValidSiteUrl(config.siteUrl)) throw new Error('Die Server-Adresse ist ungültig.');
  const oldUrl = store.get('siteUrl');
  store.save(config);

  if ('autoStart' in config) setupAutoStart();
  if (config.siteUrl && normalizeUrl(config.siteUrl) !== normalizeUrl(oldUrl)) siteView.applySiteUrl(oldUrl);

  // 3CX-Integration nach Konfigurationsänderung neu anwenden (Tab-Leiste
  // ein-/ausblenden, Web-Client laden/entladen, Menü aktualisieren).
  threecx.applyConfig();
  if (activeTab === 'phone' && !threecx.isEnabled()) activeTab = 'site';
  layoutViews();
  sendShellState();
  buildMenu();
  updateTrayMenu();
  return true;
});

// ── Tab-Leiste (shell.html) ───────────────────────────────────

const shellWindow = () => [mainWindow];

handleFromWindows('shell:retry-site', shellWindow, () => { siteView.retry(); });

handleFromWindows('shell:select-tab', shellWindow, (_event, tab) => {
  selectTab(tab);
  return getShellState();
});

handleFromWindows('shell:get-state', shellWindow, () => getShellState());

handleFromWindows('shell:open-settings', shellWindow, () => {
  openConfigWindow();
  return true;
});

handleFromWindows('finish-setup', () => [setupWindow], () => {
  if (setupWindow) {
    setupWindow.close();
  }
  createMainWindow();
  return true;
});

// GET-Anfrage mit Zeitlimit; Antwort höchstens 256 KB (reicht zur Erkennung).
function fetchText(url) {
  return new Promise((resolve) => {
    const request = net.request({ url, method: 'GET', redirect: 'follow', credentials: 'omit' });
    let body = '';
    let done = false;
    const finish = (result) => { if (done) return; done = true; clearTimeout(timeout); resolve(result); };
    const timeout = setTimeout(() => { finish({ error: 'TIMED_OUT' }); request.abort(); }, 10000);
    let finalUrl = url;
    request.on('redirect', (_status, _method, redirectUrl) => { finalUrl = redirectUrl; });
    request.on('response', (response) => {
      const end = () => finish({ statusCode: response.statusCode, body, finalUrl });
      response.on('data', (chunk) => {
        body += chunk.toString('utf8');
        if (body.length > 256 * 1024) { end(); request.abort(); }
      });
      response.on('end', end);
      response.on('error', (error) => finish({ error: error.message }));
    });
    request.on('error', (error) => finish({ error: error.message }));
    request.end();
  });
}

// → { ok, canContinue, message, url, insecure }
handleFromWindows('test-connection', settingsWindows, async (_event, input) => {
  if (!isValidSiteUrl(input)) {
    return { ok: false, canContinue: false, message: 'Bitte eine vollständige Adresse eingeben, z. B. https://meine-firma.de' };
  }
  const url = normalizeUrl(input);
  let result = null;
  for (const probe of probeUrls(url)) {
    const response = await fetchText(probe);
    const judged = judgeResponse(response);
    // Die aussagekräftigste Meldung ist die der ersten Adresse.
    if (!result || judged.ok) result = judged;
    // Leitet der Server selbst auf https bzw. mit/ohne www um, gleich diese Adresse verwenden.
    if (judged.ok && isSiteUrl(response.finalUrl, url)) {
      const u = new URL(url);
      const final = new URL(response.finalUrl);
      if (final.origin !== u.origin) result.url = final.origin + (u.pathname === '/' ? '' : u.pathname);
    }
    if (judged.ok || response.error) break;
  }
  const used = result.url || url;
  return { ...result, url: used, insecure: used.startsWith('http://') };
});

handleFromWindows('select-directory', settingsWindows, async () => {
  const win = configWindow || setupWindow;
  const result = await dialog.showOpenDialog(win, {
    properties: ['openDirectory'],
    title: 'Ordner wählen'
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

// Portal: Projektordner öffnen. Rückgabe '' oder Fehlertext.
handleFromSite('open-folder', (_event, folderPath) => {
  const base = store.get('synologyDrivePath');
  // Ohne eingestellten Ordner fragt das Portal gleich mit dem relativen Pfad
  // nach (open-nas-folder); erst dort erscheint der Hinweis.
  const result = resolveFolder(base, folderPath);
  return result.ok ? shell.openPath(result.path) : result.message;
});

handleFromSite('open-nas-folder', (_event, relativePath) =>
  openProjectFolder(resolveRelativeFolder(store.get('synologyDrivePath'), relativePath)));

// ── Notifications ─────────────────────────────────────────────

// Den Ton spielt die Tab-Leiste des Hauptfensters ab. Ein eigenes unsichtbares
// Fenster dafür würde verhindern, dass sich die App beenden lässt.
function playNotificationSound() {
  if (!store.get('notificationSoundEnabled')) return;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('shell:play-sound');
  else shell.beep();
}

function updateTrayBadge(count) {
  if (!tray || tray.isDestroyed()) return;

  const num = parseInt(count, 10) || 0;
  const tooltip = num > 0
    ? `ProjektManager Pro – ${num} ungelesen`
    : 'ProjektManager Pro';
  tray.setToolTip(tooltip);

  // macOS dock badge
  if (process.platform === 'darwin' && app.dock) {
    app.dock.setBadge(num > 0 ? String(num) : '');
  }

  // Windows: taskbar overlay icon
  if (process.platform === 'win32' && mainWindow && !mainWindow.isDestroyed()) {
    if (num > 0) {
      const file = num > 9 ? '9plus' : String(num);
      mainWindow.setOverlayIcon(nativeImage.createFromPath(path.join(__dirname, 'assets', 'badges', `${file}.png`)), `${num} ungelesen`);
    } else {
      mainWindow.setOverlayIcon(null, '');
    }
  }
}

// Systembenachrichtigung ohne Klick-Navigation (z. B. Verbindungsverlust 3CX).
function showSystemNotification(data) {
  const config = store.load();
  if (!config.notificationsEnabled) return false;
  if (!Notification.isSupported()) return false;
  const n = new Notification({
    title: data && data.title ? String(data.title) : 'ProjektManager Pro',
    body: data && data.body ? String(data.body) : '',
    icon: getIconPath(),
    silent: true
  });
  n.on('click', () => showPhoneTab());
  n.show();
  playNotificationSound();
  return true;
}

handleFromSite('show-notification', (_event, data) => {
  const config = store.load();
  if (!config.notificationsEnabled) return false;
  if (!Notification.isSupported()) return false;

  const title = data && data.title ? String(data.title) : 'ProjektManager Pro';
  const body = data && data.body ? String(data.body) : '';

  const n = new Notification({
    title,
    body,
    icon: getIconPath(),
    silent: true // We handle sound ourselves
  });

  n.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      selectTab('site');
      // Send navigation data to the web content
      const wc = siteView.getWebContents();
      if (wc && isSiteUrl(wc.getURL(), store.get('siteUrl')) && data && (data.type || data.roomId || data.url)) {
        wc.send('notification-navigate', {
          type: data.type || 'general',
          roomId: data.roomId || null,
          projectId: data.projectId || null,
          url: data.url || null
        });
      }
    }
  });

  n.show();
  playNotificationSound();

  return true;
});

handleFromSite('update-badge', (_event, count) => {
  updateTrayBadge(count);
  return true;
});

// preload.js: Brücke nur für das Portal anbieten.
ipcMain.on('site:is-portal', (event) => { event.returnValue = isFromSite(event); });
ipcMain.on('site:login-submitted', siteView.onLoginSubmitted);

handleFromWindows('credentials:clear', settingsWindows, () => credentialsModule.clearCredentials());
handleFromWindows('credentials:has', settingsWindows, () => credentialsModule.hasCredentials());
handleFromWindows('credentials:available', settingsWindows, () => credentialsModule.isAvailable());

handleFromSite('get-notification-settings', () => {
  const config = store.load();
  return {
    notificationsEnabled: config.notificationsEnabled !== false,
    notificationSoundEnabled: config.notificationSoundEnabled !== false
  };
});

// ── Helpers ───────────────────────────────────────────────────

function getIconPath() {
  // Try PNG first (for production builds), fallback to SVG
  const pngPath = path.join(__dirname, 'assets', 'icon.png');
  if (fs.existsSync(pngPath)) return pngPath;

  const buildPng = path.join(__dirname, 'build', 'icon.png');
  if (fs.existsSync(buildPng)) return buildPng;

  return path.join(__dirname, 'assets', 'icon.svg');
}
