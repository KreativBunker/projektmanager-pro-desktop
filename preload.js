// Brücke für die ProjektManager-Ansicht (WordPress). Enthält nur, was das
// Portal braucht – Einstellungen, API-Key und Dateizugriffe sind hier bewusst
// nicht erreichbar (siehe settings-preload.js).
const { contextBridge, ipcRenderer } = require('electron');

// Der Hauptprozess entscheidet anhand der Seitenadresse. Fremde Seiten
// bekommen gar keine Brücke; zusätzlich prüft jeder Aufruf den Absender.
if (ipcRenderer.sendSync('site:is-portal') === true) {
  contextBridge.exposeInMainWorld('pmpDesktop', {
    // Projektordner auf dem NAS (nur unterhalb des Synology-Drive-Ordners)
    openFolder: (folderPath) => ipcRenderer.invoke('open-folder', folderPath),
    openNasFolder: (relativePath) => ipcRenderer.invoke('open-nas-folder', relativePath),

    // Benachrichtigungen
    showNotification: (data) => ipcRenderer.invoke('show-notification', data),
    updateBadge: (count) => ipcRenderer.invoke('update-badge', count),
    getNotificationSettings: () => ipcRenderer.invoke('get-notification-settings'),
    onNotificationNavigate: (callback) => {
      ipcRenderer.on('notification-navigate', (_event, data) => callback(data));
    },

    isDesktopApp: true
  });

  // Hell/Dunkel des Portals an die App melden. Seiten ohne Angabe (Anmeldung,
  // Backend) melden nichts, die App behält dann ihre Darstellung.
  window.addEventListener('DOMContentLoaded', () => {
    const html = document.documentElement;
    const report = () => {
      const theme = html.getAttribute('data-pmp-theme');
      if (theme) ipcRenderer.send('site:theme', theme);
    };
    report();
    new MutationObserver(report).observe(html, { attributes: true, attributeFilter: ['data-pmp-theme'] });
  });

  // „Automatisch angemeldet bleiben“: Eingaben im WordPress- bzw.
  // Portal-Anmeldeformular melden. Ob und wann sie gespeichert werden,
  // entscheidet der Hauptprozess.
  window.addEventListener('submit', (event) => {
    const form = event.target;
    if (!form || !form.querySelector) return;
    const user = form.querySelector('#user_login, #pmp-user-login');
    const pass = form.querySelector('#user_pass, #pmp-user-pass');
    if (user && pass && user.value && pass.value) {
      ipcRenderer.send('site:login-submitted', { username: user.value, password: pass.value });
    }
  }, true);
}
