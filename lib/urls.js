// Adress-Prüfungen: Was gehört zum konfigurierten Portal, was darf ans
// Betriebssystem übergeben werden? Reine Funktionen, siehe tests/urls.test.js.

const EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'tel:']);

function normalizeUrl(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  return /^https?:\/\//i.test(u) ? u : 'https://' + u;
}

function parse(url) {
  try { return new URL(url); } catch (_) { return null; }
}

// Vollständige, brauchbare Serveradresse? ("mein server" ist keine.)
function isValidSiteUrl(url) {
  const text = normalizeUrl(url);
  if (!text || /\s/.test(text)) return false;
  const u = parse(text);
  return !!u && (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname && !u.username && !u.password;
}

// Herkunft der konfigurierten Seite, z. B. "https://firma.de" ('' wenn ungültig).
function siteOrigin(siteUrl) {
  const u = isValidSiteUrl(siteUrl) ? parse(normalizeUrl(siteUrl)) : null;
  return u ? u.origin : '';
}

function bareHost(hostname) {
  return hostname.toLowerCase().replace(/^www\./, '');
}

// Gehört die Adresse zum konfigurierten Portal? Verglichen wird die Herkunft
// (Protokoll, Host, Port), nie der Textanfang. Zwei Abweichungen sind erlaubt,
// weil Server sie üblicherweise selbst per Umleitung herstellen und bestehende
// Einstellungen sonst nicht mehr funktionieren würden: http → https und
// "www." davor oder nicht (nur bei Standard-Ports).
function isSiteUrl(url, siteUrl) {
  const site = parse(siteOrigin(siteUrl));
  const target = parse(url);
  if (!site || !target) return false;
  if (target.protocol !== 'https:' && target.protocol !== 'http:') return false;
  if (target.origin === site.origin) return true;
  if (site.port || target.port) return false;
  if (site.protocol === 'https:' && target.protocol !== 'https:') return false;
  return bareHost(target.hostname) === bareHost(site.hostname);
}

// Darf ein Fenster mit dieser Adresse aus dem Portal heraus geöffnet werden?
// about:blank und blob: nutzt das Portal für Druckansichten und PDF-Vorschauen.
function isSiteChildUrl(url, siteUrl) {
  if (url === '' || url === 'about:blank') return true;
  if (/^blob:/i.test(url)) return isSiteUrl(url.slice(5), siteUrl);
  return isSiteUrl(url, siteUrl);
}

function isSafeExternalUrl(url) {
  const u = parse(url);
  return !!u && EXTERNAL_PROTOCOLS.has(u.protocol);
}

module.exports = { normalizeUrl, isValidSiteUrl, siteOrigin, isSiteUrl, isSiteChildUrl, isSafeExternalUrl };
