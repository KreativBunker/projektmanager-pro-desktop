// Browser-Rechte der Portal-Ansicht: nur für das Portal selbst und nur, was es
// braucht (Mikrofon für Sprachnotizen und Besprechungen, Benachrichtigungen,
// Kopieren, Vollbild). Kamera, Standort usw. bleiben gesperrt.

const { isSiteUrl, isSafeExternalUrl } = require('./urls');

const ALLOWED = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen']);

function allowSitePermission(permission, { requestingUrl, siteUrl, mediaTypes, externalUrl }) {
  if (!isSiteUrl(requestingUrl, siteUrl)) return false;
  if (permission === 'media') {
    const types = mediaTypes || [];
    return types.length > 0 && types.every((t) => t === 'audio');
  }
  if (permission === 'openExternal') return isSafeExternalUrl(externalUrl);
  return ALLOWED.has(permission);
}

module.exports = { allowSitePermission };
