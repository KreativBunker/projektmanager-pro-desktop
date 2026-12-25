const { app } = require('electron');
const path = require('path');
const { createConfigFile } = require('./lib/config-file');

const configPath = path.join(app.getPath('userData'), 'config.json');

const defaults = {
  siteUrl: '',
  downloadPath: app.getPath('downloads'),
  synologyDrivePath: '',
  openFilesLocally: true,
  notificationsEnabled: true,
  notificationSoundEnabled: true,
  autoLoginEnabled: false,
  autoStart: false,
  // WordPress-Login-Name (nicht geheim) – gespiegelt aus den verschlüsselten
  // Zugangsdaten, damit Abläufe, die nur den Namen brauchen (z. B. „dokumentiert
  // von" beim Anruf), keinen macOS-Schlüsselbund-Dialog auslösen.
  authorLogin: '',
  // Adresse, für die die gespeicherten Zugangsdaten gelten (nur dort einsetzen).
  credentialsOrigin: '',
  // Zuletzt vom Portal gemeldete Darstellung ('light' | 'dark')
  theme: 'light',
  windowBounds: { width: 1280, height: 800 },
  // 3CX-Integration
  threecxEnabled: false,
  threecxUrl: '',          // URL des 3CX-Web-Clients
  threecxApiKey: '',       // API-Key für die WordPress-REST-API
  threecxPopupSeconds: 60, // Auto-Ausblenden des Anrufer-Popups (Minimum 60 s)
  threecxMicrophone: true // Mikrofon für den 3CX-Web-Client freigeben (ohne kann 3CX keine Anrufe annehmen)
};

const file = createConfigFile(configPath, defaults);

module.exports = { ...file, defaults };
