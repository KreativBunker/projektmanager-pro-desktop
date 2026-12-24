// ── Downloads aus dem Portal ──────────────────────────────────

const { app, dialog, Notification, shell } = require('electron');
const fs = require('fs');
const store = require('./store');
const { uniquePath, canAutoOpen } = require('./lib/downloads');

const active = new Map(); // DownloadItem → Zielpfad

function downloadDir() {
  const dir = store.get('downloadPath');
  try {
    if (dir && fs.statSync(dir).isDirectory()) return dir;
  } catch (_) {}
  return app.getPath('downloads');
}

function attach(ses, { getMainWindow, getIconPath }) {
  const mainWindow = () => {
    const win = getMainWindow();
    return win && !win.isDestroyed() ? win : null;
  };

  // Gesamtfortschritt aller Downloads in Taskleiste bzw. Dock.
  const showProgress = () => {
    const win = mainWindow();
    if (!win) return;
    let received = 0, total = 0, unknown = false;
    for (const item of active.keys()) {
      received += item.getReceivedBytes();
      total += item.getTotalBytes();
      if (!item.getTotalBytes()) unknown = true;
    }
    // Werte über 1 bedeuten „läuft, Dauer unbekannt“, -1 entfernt die Anzeige.
    win.setProgressBar(active.size === 0 ? -1 : (unknown ? 2 : received / total));
  };

  const onCompleted = (filePath) => {
    if (store.get('openFilesLocally')) {
      if (canAutoOpen(filePath)) shell.openPath(filePath);
      else shell.showItemInFolder(filePath);
    }
    if (Notification.isSupported()) {
      const n = new Notification({ title: 'Download abgeschlossen', body: filePath.split(/[\\/]/).pop(), icon: getIconPath() });
      n.on('click', () => shell.showItemInFolder(filePath));
      n.show();
    }
  };

  const askRetry = async (name) => {
    const options = {
      type: 'warning',
      title: 'Download abgebrochen',
      message: `„${name}“ konnte nicht vollständig geladen werden.`,
      detail: 'Bitte prüfen Sie die Internetverbindung und laden Sie die Datei erneut.',
      buttons: ['Erneut laden', 'Schließen'],
      defaultId: 0,
      cancelId: 1
    };
    const win = mainWindow();
    const { response } = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
    return response === 0;
  };

  ses.on('will-download', (_event, item) => {
    const taken = (p) => fs.existsSync(p) || [...active.values()].includes(p);
    const filePath = uniquePath(downloadDir(), item.getFilename(), taken);
    item.setSavePath(filePath);
    active.set(item, filePath);

    // Nach mehreren eigenen Versuchen meldet Chromium „interrupted“ und wartet.
    let asking = false;
    item.on('updated', async (_e, state) => {
      showProgress();
      if (state !== 'interrupted' || asking) return;
      asking = true;
      const again = await askRetry(item.getFilename());
      asking = false;
      if (again && item.canResume()) item.resume();
      else {
        const url = item.getURL();
        item.cancel();
        if (again) ses.downloadURL(url);
      }
    });
    item.once('done', async (_e, state) => {
      const name = item.getFilename();
      const url = item.getURL();
      active.delete(item);
      showProgress();
      if (state === 'completed') onCompleted(filePath);
      else if (state === 'interrupted' && await askRetry(name)) ses.downloadURL(url);
    });
  });
}

module.exports = { attach, downloadDir };
