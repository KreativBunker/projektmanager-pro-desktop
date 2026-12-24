// IPC-Aufrufe nur vom erwarteten Absender annehmen.
const { ipcMain } = require('electron');
const store = require('./store');
const { isSiteUrl } = require('./lib/urls');

// Aufrufe des Portals: Hauptrahmen einer Seite der konfigurierten Adresse.
function isFromSite(event) {
  const frame = event.senderFrame;
  return !!frame && !frame.parent && isSiteUrl(frame.url, store.get('siteUrl'));
}

// Aufrufe eigener Fenster: genau dieses Fenster mit seiner lokalen Datei.
function isFromWindow(event, win) {
  const frame = event.senderFrame;
  return !!win && !win.isDestroyed() && event.sender === win.webContents
    && !!frame && !frame.parent && frame.url.startsWith('file://');
}

function handle(channel, isAllowed, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isAllowed(event)) {
      console.warn('[ipc] Abgelehnt:', channel, event.senderFrame ? event.senderFrame.origin : '(kein Rahmen)');
      throw new Error('Nicht erlaubt.');
    }
    return handler(event, ...args);
  });
}

// getWindows liefert die Fenster, aus denen der Aufruf kommen darf.
function handleFromWindows(channel, getWindows, handler) {
  handle(channel, (event) => getWindows().some((win) => isFromWindow(event, win)), handler);
}

function handleFromSite(channel, handler) {
  handle(channel, isFromSite, handler);
}

// Eigene Fenster zeigen nur ihre lokale Datei: keine Navigation (z. B. durch
// hineingezogene Dateien oder Links), keine weiteren Fenster.
function lockLocalWindow(win) {
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

module.exports = { isFromSite, handleFromSite, handleFromWindows, lockLocalWindow };
