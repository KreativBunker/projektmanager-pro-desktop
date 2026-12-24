const { shell } = require('electron');
const { isSafeExternalUrl } = require('./lib/urls');

// Adresse im Standardprogramm öffnen – nur https, http, mailto und tel.
function openExternal(url) {
  if (!isSafeExternalUrl(url)) {
    console.warn('[link] Nicht geöffnet (Protokoll nicht erlaubt):', String(url).slice(0, 40));
    return false;
  }
  shell.openExternal(url).catch((err) => console.warn('[link] Öffnen fehlgeschlagen:', err.message));
  return true;
}

module.exports = { openExternal };
