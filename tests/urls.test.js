const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeUrl, isValidSiteUrl, siteOrigin, isSiteUrl, isSiteChildUrl, isSafeExternalUrl } = require('../lib/urls');

test('B058: nur die Herkunft des Portals zählt, nicht der Textanfang', () => {
  const site = 'https://firma.test';
  assert.ok(isSiteUrl('https://firma.test/projekte/?a=1', site));
  for (const url of [
    'https://firma.test.angreifer.test/', 'https://firma.test@angreifer.test/', 'https://angreifer.test/https://firma.test',
    'https://sub.firma.test/', 'https://firma.test:8443/', 'http://firma.test/', 'file:///etc/passwd', 'about:blank', '', null,
  ]) assert.equal(isSiteUrl(url, site), false, String(url));
});

test('bestehende Einstellungen: Umleitung http → https und mit/ohne www bleibt in der App', () => {
  assert.ok(isSiteUrl('https://firma.test/', 'http://firma.test'));
  assert.ok(isSiteUrl('https://www.firma.test/', 'firma.test'));
  assert.ok(isSiteUrl('https://firma.test/', 'https://www.firma.test/projektboard/'));
  assert.equal(isSiteUrl('https://firma.test/', 'http://firma.test:8080'), false);
});

test('Portal ohne gültige Adresse passt auf nichts', () => {
  assert.equal(isSiteUrl('https://x.test/', ''), false);
  assert.equal(isSiteUrl('https://x.test/', 'mein server'), false);
});

test('Fenster des Portals: leer und eigene blob:-Adressen', () => {
  assert.ok(isSiteChildUrl('about:blank', 'https://firma.test'));
  assert.ok(isSiteChildUrl('blob:https://firma.test/1234', 'https://firma.test'));
  assert.equal(isSiteChildUrl('blob:https://evil.test/1234', 'https://firma.test'), false);
  assert.equal(isSiteChildUrl('javascript:alert(1)', 'https://firma.test'), false);
});

test('B252: nur erlaubte Protokolle ans Betriebssystem', () => {
  for (const url of ['https://a.test', 'http://a.test', 'mailto:a@b.test', 'tel:+4930123']) assert.ok(isSafeExternalUrl(url), url);
  for (const url of ['ms-msdt:/id', 'smb://evil.test/x', 'file:///bin/ls', 'javascript:1', '\\\\evil\\x', '', undefined]) assert.equal(isSafeExternalUrl(url), false, String(url));
});

test('Adressprüfung der Einrichtung', () => {
  assert.equal(normalizeUrl(' firma.test '), 'https://firma.test');
  assert.equal(siteOrigin('HTTPS://Firma.test/x'), 'https://firma.test');
  assert.equal(isValidSiteUrl('mein server'), false);
  assert.equal(isValidSiteUrl('https://user:pw@firma.test'), false);
  assert.ok(isValidSiteUrl('firma.test/unterordner'));
});
