// Verbindungstest und verständliche Fehlertexte.

const NET_ERRORS = [
  [/NAME_NOT_RESOLVED|NAME_RESOLUTION|ENOTFOUND/, 'Diese Adresse wurde nicht gefunden. Bitte Schreibweise prüfen.', false],
  [/INTERNET_DISCONNECTED|NETWORK_CHANGED|NETWORK_IO_SUSPENDED|ADDRESS_UNREACHABLE/, 'Keine Netzwerkverbindung. Bitte Internet, WLAN oder VPN prüfen.', true],
  [/CONNECTION_REFUSED|ECONNREFUSED/, 'Der Server lehnt die Verbindung ab.', true],
  [/TIMED_OUT|TIMEOUT/i, 'Der Server antwortet nicht rechtzeitig.', true],
  [/CERT_|SSL_/, 'Die Verschlüsselung (Zertifikat) des Servers ist fehlerhaft.', false],
  [/TOO_MANY_REDIRECTS/, 'Der Server leitet endlos um.', false],
];

function lookupNetError(error) {
  const text = String(error || '');
  return NET_ERRORS.find(([rx]) => rx.test(text));
}

function describeNetError(error) {
  const hit = lookupNetError(error);
  return hit ? hit[1] : 'Der Server ist nicht erreichbar.' + (error ? ' (' + error + ')' : '');
}

const STATUS_TEXT = {
  401: 'Der Server verlangt eine Anmeldung (401).',
  403: 'Der Server verweigert den Zugriff (403), z. B. durch eine Firewall.',
  404: 'Unter dieser Adresse wurde ProjektManager Pro nicht gefunden (404).',
  405: 'Der Server lässt die Prüfanfrage nicht zu (405).',
  429: 'Der Server hat zu viele Anfragen erhalten (429). Bitte kurz warten.',
  503: 'Der Server ist vorübergehend nicht verfügbar (503), z. B. im Wartungsmodus.',
};

// Bewertet die Antwort auf /wp-json/pmp/v1 (Namensraum des Plugins).
// res: { statusCode, body } oder { error }
// → { ok, canContinue, message }
function judgeResponse(res) {
  if (res.error) {
    const hit = lookupNetError(res.error);
    return { ok: false, canContinue: hit ? hit[2] : true, message: describeNetError(res.error) };
  }
  let data = null;
  try { data = JSON.parse(res.body); } catch (_) {}
  if (res.statusCode < 400 && data && data.namespace === 'pmp/v1') {
    return { ok: true, canContinue: true, message: 'Verbindung erfolgreich! ProjektManager Pro gefunden.' };
  }
  if (res.statusCode < 400) {
    return { ok: false, canContinue: true, message: 'Der Server antwortet, aber ProjektManager Pro wurde dort nicht erkannt.' };
  }
  const message = STATUS_TEXT[res.statusCode]
    || (res.statusCode >= 500 ? `Der Server meldet einen Fehler (${res.statusCode}).` : `Der Server lehnt die Anfrage ab (${res.statusCode}).`);
  return { ok: false, canContinue: true, message };
}

// Adressen, unter denen der Namensraum abgefragt wird: übliche Permalinks und
// die Variante ohne, jeweils auch für Adressen mit Unterseite (…/projektboard/).
function probeUrls(siteUrl) {
  const u = new URL(siteUrl);
  const bases = [u.origin + u.pathname.replace(/\/+$/, ''), u.origin];
  const urls = [];
  for (const base of new Set(bases)) urls.push(base + '/wp-json/pmp/v1', base + '/?rest_route=/pmp/v1');
  return urls;
}

// Fehlertext für die 3CX-Schnittstelle des Plugins.
function describeApiError(err) {
  const status = err && err.status;
  if (status === 401 || status === 403) return 'API-Key ungültig. Bitte in den Einstellungen unter „3CX-Telefonie“ prüfen.';
  if (status === 503) return 'In WordPress ist kein API-Key für die 3CX-Telefonie hinterlegt oder der Server ist im Wartungsmodus.';
  if (status === 404) return 'Die 3CX-Schnittstelle wurde nicht gefunden. Bitte Server-URL und Plugin prüfen.';
  if (status) return `Der Server meldet einen Fehler (${status}).`;
  return describeNetError(err && err.message);
}

module.exports = { describeNetError, judgeResponse, probeUrls, describeApiError };
