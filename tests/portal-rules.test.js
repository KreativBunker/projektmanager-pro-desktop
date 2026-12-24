const test = require('node:test');
const assert = require('node:assert/strict');
const { allowSitePermission } = require('../lib/permissions');
const { isLogoutUrl, loginStep } = require('../lib/login');
const { judgeResponse, probeUrls, describeApiError } = require('../lib/connection');

const siteUrl = 'https://firma.test';

test('B250: nur benötigte Rechte und nur für das Portal', () => {
  const ask = (permission, extra) => allowSitePermission(permission, { requestingUrl: siteUrl + '/x', siteUrl, ...extra });
  assert.ok(ask('media', { mediaTypes: ['audio'] }));
  assert.ok(ask('notifications'));
  assert.ok(ask('clipboard-sanitized-write'));
  assert.equal(ask('media', { mediaTypes: ['audio', 'video'] }), false);
  assert.equal(ask('media', { mediaTypes: [] }), false);
  for (const p of ['geolocation', 'display-capture', 'clipboard-read', 'midi', 'hid']) assert.equal(ask(p), false, p);
  assert.equal(allowSitePermission('notifications', { requestingUrl: 'https://evil.test', siteUrl }), false);
  assert.ok(ask('openExternal', { externalUrl: 'mailto:a@b.test' }));
  assert.equal(ask('openExternal', { externalUrl: 'ms-msdt:/id' }), false);
});

const base = { url: siteUrl + '/projektboard/', hasLoginForm: true, enabled: true, pendingLogin: null, autoSubmitted: false };

test('B247/B248: Anmeldung einsetzen, merken, verwerfen', () => {
  assert.equal(loginStep(base), 'fill');
  assert.equal(loginStep({ ...base, enabled: false }), 'none');
  assert.equal(loginStep({ ...base, url: 'http://firma.test/wp-login.php' }), 'none');
  assert.equal(loginStep({ ...base, autoSubmitted: true }), 'forget');
  assert.equal(loginStep({ ...base, hasLoginForm: false, pendingLogin: {} }), 'save');
  assert.equal(loginStep({ ...base, pendingLogin: {} }), 'none', 'falsch getippt: nicht merken');
  assert.equal(loginStep({ ...base, hasLoginForm: false }), 'none');
});

test('B249: nach bewusster Abmeldung nicht wieder anmelden', () => {
  assert.equal(loginStep({ ...base, url: siteUrl + '/wp-login.php?loggedout=true&wp_lang=de_DE' }), 'forget');
  assert.ok(isLogoutUrl(siteUrl + '/wp-login.php?action=logout&_wpnonce=1'));
  assert.equal(isLogoutUrl(siteUrl + '/wp-login.php'), false);
  assert.equal(isLogoutUrl(siteUrl + '/?loggedout=true'), false);
});

test('B254: Verbindungstest unterscheidet die Fälle', () => {
  const ok = judgeResponse({ statusCode: 200, body: '{"namespace":"pmp/v1","routes":{}}' });
  assert.ok(ok.ok);
  const other = judgeResponse({ statusCode: 200, body: '<html>' });
  assert.equal(other.ok, false);
  assert.equal(other.canContinue, true);
  for (const statusCode of [401, 403, 404, 405, 500, 503]) {
    const r = judgeResponse({ statusCode, body: '' });
    assert.equal(r.ok, false);
    assert.equal(r.canContinue, true);
    assert.match(r.message, new RegExp(String(statusCode)));
  }
  assert.equal(judgeResponse({ error: 'net::ERR_NAME_NOT_RESOLVED' }).canContinue, false);
  assert.equal(judgeResponse({ error: 'TIMED_OUT' }).canContinue, true);
  assert.deepEqual(probeUrls('https://firma.test/projektboard/'), [
    'https://firma.test/projektboard/wp-json/pmp/v1', 'https://firma.test/projektboard/?rest_route=/pmp/v1',
    'https://firma.test/wp-json/pmp/v1', 'https://firma.test/?rest_route=/pmp/v1',
  ]);
});

test('B245: falscher API-Key wird benannt', () => {
  assert.match(describeApiError({ status: 401 }), /API-Key ungültig/);
  assert.match(describeApiError(new Error('Timeout')), /antwortet nicht/);
});
