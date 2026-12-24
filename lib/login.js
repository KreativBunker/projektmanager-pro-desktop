// Entscheidung, was nach dem Laden einer Portal-Seite mit den gespeicherten
// Zugangsdaten passiert.

// Bewusste Abmeldung (WordPress-Abmeldelink bzw. Seite danach)?
function isLogoutUrl(url) {
  try {
    const u = new URL(url);
    if (!u.pathname.endsWith('/wp-login.php')) return false;
    return u.searchParams.get('action') === 'logout' || u.searchParams.get('loggedout') === 'true';
  } catch (_) {
    return false;
  }
}

// → 'fill'   gespeicherte Daten einsetzen und absenden
//   'forget' gespeicherte Daten löschen (falsches Passwort bzw. abgemeldet)
//   'save'   gerade von Hand eingegebene Daten merken (Anmeldung hat geklappt)
//   'none'
function loginStep({ url, hasLoginForm, enabled, pendingLogin, autoSubmitted }) {
  if (isLogoutUrl(url)) return 'forget';
  if (!enabled) return 'none';
  if (!hasLoginForm) return pendingLogin ? 'save' : 'none';
  if (autoSubmitted) return 'forget';
  if (!/^https:/i.test(url)) return 'none'; // nie über eine unverschlüsselte Verbindung
  return pendingLogin ? 'none' : 'fill';
}

module.exports = { isLogoutUrl, loginStep };
