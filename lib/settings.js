// Einstellungen, die Einrichtungsassistent und Einstellungsfenster speichern
// dürfen, mit erwartetem Typ. Alles andere wird verworfen.

const TYPES = {
  siteUrl: 'string',
  downloadPath: 'string',
  synologyDrivePath: 'string',
  openFilesLocally: 'boolean',
  notificationsEnabled: 'boolean',
  notificationSoundEnabled: 'boolean',
  autoLoginEnabled: 'boolean',
  autoStart: 'boolean',
  setupCompleted: 'boolean',
  threecxEnabled: 'boolean',
  threecxUrl: 'string',
  threecxApiKey: 'string',
  threecxPopupSeconds: 'number',
  threecxMicrophone: 'boolean',
};

function pickSettings(input) {
  const out = {};
  for (const [key, type] of Object.entries(TYPES)) {
    const value = input ? input[key] : undefined;
    if (typeof value === type && !(type === 'number' && !Number.isFinite(value))) out[key] = value;
  }
  return out;
}

module.exports = { pickSettings };
