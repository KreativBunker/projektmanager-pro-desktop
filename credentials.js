const { app, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');

const credentialsPath = path.join(app.getPath('userData'), 'credentials.bin');

// Den (nicht geheimen) Login-Namen im Klartext-Store spiegeln. So können
// Abläufe, die nur den Namen benötigen, ihn ohne safeStorage/Schlüsselbund
// lesen – das vermeidet den macOS-Passwortdialog im Alltag.
function mirrorAuthorLogin(username) {
  const name = typeof username === 'string' ? username : '';
  try { if (store.get('authorLogin') !== name) store.set('authorLogin', name); } catch (_) {}
}

async function isAvailable() {
  try {
    // Ohne Schlüsselbund „verschlüsselt“ Linux nur mit einem festen Schlüssel –
    // dort keine Passwörter ablegen.
    if (process.platform === 'linux' && ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())) return false;
    return await safeStorage.isAsyncEncryptionAvailable();
  } catch (_) {
    return false;
  }
}

// origin: Herkunft der Seite, auf der die Daten eingegeben wurden. Sie werden
// nur dort wieder eingesetzt.
async function saveCredentials({ username, password, origin }) {
  if (typeof username !== 'string' || typeof password !== 'string' || !origin) return false;
  if (!(await isAvailable())) return false;

  const encrypted = await safeStorage.encryptStringAsync(JSON.stringify({ username, password, origin }));
  fs.mkdirSync(path.dirname(credentialsPath), { recursive: true });
  fs.writeFileSync(credentialsPath, encrypted, { mode: 0o600 });
  store.set('credentialsOrigin', origin);
  mirrorAuthorLogin(username);
  return true;
}

// origin: Herkunft der Anmeldeseite, auf der die Daten eingesetzt werden sollen.
async function getCredentials(origin) {
  if (!origin || !hasCredentials()) return null;
  // Ältere Versionen haben die Adresse nicht mitgespeichert: Vorhandene Daten
  // gelten dann für die eingestellte Seite, auf der sie nun gebraucht werden.
  if (!store.get('credentialsOrigin')) store.set('credentialsOrigin', origin);
  // Vor dem Entschlüsseln prüfen, damit kein unnötiger Schlüsselbund-Dialog erscheint.
  if (store.get('credentialsOrigin') !== origin) return null;
  if (!(await isAvailable())) return null;
  try {
    const { result } = await safeStorage.decryptStringAsync(fs.readFileSync(credentialsPath));
    const parsed = JSON.parse(result);
    if (typeof parsed.username !== 'string' || typeof parsed.password !== 'string') return null;
    if (parsed.origin && parsed.origin !== origin) return null;
    mirrorAuthorLogin(parsed.username); // Klartext-Spiegel aktuell halten
    return { username: parsed.username, password: parsed.password };
  } catch (err) {
    console.warn('[login] Zugangsdaten nicht lesbar:', err.message);
    return null;
  }
}

// Login-Name ohne safeStorage/Schlüsselbund. Wird beim Speichern der
// Zugangsdaten bzw. beim (ohnehin nötigen) Entschlüsseln zum Auto-Login
// befüllt – siehe mirrorAuthorLogin.
function getAuthorLogin() {
  try {
    const v = store.get('authorLogin');
    return typeof v === 'string' ? v : '';
  } catch (_) {
    return '';
  }
}

function clearCredentials() {
  try {
    if (fs.existsSync(credentialsPath)) fs.unlinkSync(credentialsPath);
  } catch (_) {}
  if (store.get('credentialsOrigin')) store.set('credentialsOrigin', '');
  mirrorAuthorLogin('');
  return true;
}

function hasCredentials() {
  return fs.existsSync(credentialsPath);
}

module.exports = { saveCredentials, getCredentials, getAuthorLogin, clearCredentials, hasCredentials, isAvailable };
