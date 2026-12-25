// Brücke für Einrichtungsassistent (setup.html) und Einstellungen (config.html).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pmpSettings', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (config) => ipcRenderer.invoke('save-config', config),
  testConnection: (url) => ipcRenderer.invoke('test-connection', url),
  testApiKey: (url, apiKey) => ipcRenderer.invoke('threecx:test-key', url, apiKey),
  finishSetup: () => ipcRenderer.invoke('finish-setup'),
  selectDirectory: () => ipcRenderer.invoke('select-directory'),

  // Zugangsdaten (verschlüsselt über den System-Schlüsselbund)
  credentials: {
    clear: () => ipcRenderer.invoke('credentials:clear'),
    has: () => ipcRenderer.invoke('credentials:has'),
    available: () => ipcRenderer.invoke('credentials:available')
  }
});

// Hell oder Dunkel, wie im Portal gewählt (theme.js, theme-page.js).
contextBridge.exposeInMainWorld('pmpTheme', {
  initial: ipcRenderer.sendSync('theme:get'),
  onChange: (callback) => ipcRenderer.on('theme:changed', (_event, theme) => callback(theme)),
});
