// ── Darstellung (Hell/Dunkel) ─────────────────────────────────
//
// Gewählt wird nur im Portal („Mein Konto“ → „Darstellung“). preload.js meldet
// das Ergebnis, die eigenen Fenster übernehmen es sofort und beim nächsten Start.
// nativeTheme bleibt unberührt: Sonst könnte das Portal bei „Wie mein Gerät“ das
// Gerät nicht mehr erkennen, und der 3CX-Web-Client würde sich mit umstellen.

const { BrowserWindow, ipcMain } = require('electron');
const store = require('./store');
const { isFromSite } = require('./ipc-guard');
const { COLORS, isTheme, normalizeTheme } = require('./lib/theme');

const current = () => normalizeTheme(store.get('theme'));
const colors = () => COLORS[current()];

function set(theme) {
  if (!isTheme(theme) || theme === current()) return;
  store.set('theme', theme);
  for (const win of BrowserWindow.getAllWindows()) {
    // Fenster, die das Portal selbst geöffnet hat, kümmern sich um sich selbst.
    if (!win.webContents.getURL().startsWith('file://')) continue;
    win.setBackgroundColor(colors().background);
    win.webContents.send('theme:changed', theme);
  }
}

ipcMain.on('theme:get', (event) => { event.returnValue = current(); });
ipcMain.on('site:theme', (event, theme) => { if (isFromSite(event)) set(theme); });

module.exports = { colors, set };
