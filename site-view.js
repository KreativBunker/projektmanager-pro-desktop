// ── ProjektManager-Ansicht (WordPress) ────────────────────────
//
// Eingebettete Ansicht des Portals: Navigation nur innerhalb der
// konfigurierten Adresse, Rechte, Anmeldung mit gespeicherten Zugangsdaten und
// automatischer Neuversuch, wenn der Server nicht erreichbar ist.

const { app, WebContentsView, session } = require('electron');
const path = require('path');
const store = require('./store');
const credentials = require('./credentials');
const theme = require('./theme');
const downloads = require('./downloads');
const { openExternal } = require('./external');
const { isFromSite } = require('./ipc-guard');
const { normalizeUrl, siteOrigin, isSiteUrl, isSiteChildUrl } = require('./lib/urls');
const { allowSitePermission } = require('./lib/permissions');
const { describeNetError } = require('./lib/connection');
const { isLogoutUrl, loginStep } = require('./lib/login');

// Persistent session partition – keeps cookies (and thus WordPress login) across app restarts
const PERSIST_PARTITION = 'persist:pmp';
const RETRY_MIN_MS = 5 * 1000;
const RETRY_MAX_MS = 60 * 1000;

let view = null;
let sessionReady = false;
let helpers = { onStateChange: () => {}, onTitle: () => {}, getMainWindow: () => null, onPmpUrl: () => {} };

// Ladezustand: failed blendet in der Tab-Leiste den Hinweis statt der Ansicht ein.
const load = { failed: false, attemptFailed: false, detail: '', url: '', nextRetryAt: null, delay: RETRY_MIN_MS, timer: null };

// Anmeldung: gerade eingegebene Daten (bis klar ist, ob sie stimmen) und ob die
// App zuletzt selbst ein Formular abgesendet hat.
let pendingLogin = null;
let autoSubmitted = false;

const siteUrl = () => normalizeUrl(store.get('siteUrl'));
const isPmpUrl = (url) => /^pmp:/i.test(url);

function getSession() {
  return session.fromPartition(PERSIST_PARTITION);
}

function setupSession() {
  if (sessionReady) return;
  sessionReady = true;
  const ses = getSession();

  // Identify as PM-Pro desktop client so the WordPress plugin can apply
  // desktop-specific behaviour (e.g. long-lived auth cookies).
  ses.setUserAgent(`${ses.getUserAgent()} PMPDesktop/${app.getVersion()}`);

  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(allowSitePermission(permission, {
      requestingUrl: details.requestingUrl || wc.getURL(),
      siteUrl: siteUrl(),
      mediaTypes: details.mediaTypes,
      externalUrl: details.externalURL,
    }));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => allowSitePermission(permission, {
    requestingUrl: requestingOrigin,
    siteUrl: siteUrl(),
    // Ohne Angabe der Geräteart ist nur die allgemeine Geräteliste gemeint.
    mediaTypes: [details.mediaType === 'video' ? 'video' : 'audio'],
    externalUrl: details.externalURL,
  }));

  downloads.attach(ses, helpers);
}

// ── Navigation ────────────────────────────────────────────────

function leave(url) {
  if (isPmpUrl(url)) helpers.onPmpUrl(url);
  else openExternal(url);
}

// Fremde Adressen nie in der App laden, egal ob Link, Skript oder
// Server-Umleitung – sie gehen in den Standard-Browser.
function guardNavigation(wc, isChild) {
  const check = (details, isRedirect) => {
    if (details.isMainFrame === false || isSiteChildUrl(details.url, siteUrl())) return;
    details.preventDefault();
    if (isRedirect && !isChild && !wc.getURL()) {
      markFailed(`Die eingestellte Adresse leitet auf ${new URL(details.url).host} um. Bitte tragen Sie die richtige Adresse in den Einstellungen ein.`, '', false);
      return;
    }
    leave(details.url);
    // Das Portal öffnet teils erst ein leeres Fenster und lenkt es dann um
    // (z. B. Teams-Besprechung) – dieses nicht leer stehen lassen.
    if (isChild && ['', 'about:blank'].includes(wc.getURL())) setImmediate(() => { if (!wc.isDestroyed()) wc.close(); });
  };
  wc.on('will-navigate', (details) => check(details, false));
  wc.on('will-redirect', (details) => check(details, true));

  wc.setWindowOpenHandler(({ url }) => {
    if (isSiteChildUrl(url, siteUrl())) return { action: 'allow' };
    leave(url);
    return { action: 'deny' };
  });
  wc.on('did-create-window', (child) => guardNavigation(child.webContents, true));
}

// ── Laden und Neuversuch ──────────────────────────────────────

function clearRetry() {
  if (load.timer) clearTimeout(load.timer);
  load.timer = null;
  load.nextRetryAt = null;
}

function markFailed(detail, url, withRetry = true) {
  clearRetry();
  load.attemptFailed = true;
  load.failed = true;
  load.detail = detail;
  if (url) load.url = url;
  if (withRetry) {
    load.nextRetryAt = Date.now() + load.delay;
    load.timer = setTimeout(retry, load.delay);
    load.delay = Math.min(load.delay * 2, RETRY_MAX_MS);
  }
  helpers.onStateChange();
}

function markLoaded() {
  clearRetry();
  load.delay = RETRY_MIN_MS;
  if (!load.failed) return;
  load.failed = false;
  load.detail = '';
  helpers.onStateChange();
}

function retry() {
  clearRetry();
  if (!view) return;
  loadUrl(isSiteUrl(load.url, siteUrl()) ? load.url : siteUrl());
  helpers.onStateChange();
}

function loadUrl(url) {
  if (view && url) view.webContents.loadURL(url).catch(() => {}); // Fehler meldet did-fail-load
}

// Startseite des Portals laden (Start, neue Adresse, Abmelden).
function open() {
  clearRetry();
  load.delay = RETRY_MIN_MS;
  load.url = '';
  loadUrl(siteUrl());
}

function attachLoadState(wc) {
  wc.on('did-start-navigation', (details) => {
    if (!details.isMainFrame || details.isSameDocument) return;
    load.attemptFailed = false;
    if (isLogoutUrl(details.url)) forgetAccount();
  });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3: Navigation ersetzt/abgebrochen, kein Fehler
    console.warn('[site] Ladefehler:', code, desc);
    pendingLogin = null;
    autoSubmitted = false;
    markFailed(describeNetError(desc || code), url);
  });
  wc.on('did-finish-load', () => {
    if (load.attemptFailed) return; // Fehlerseite von Chromium
    markLoaded();
    handleLogin(wc).catch((err) => console.warn('[login]', err.message));
  });
  wc.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return;
    markFailed('Die Ansicht wurde unerwartet beendet.', wc.getURL());
  });
}

// ── Anmeldung ─────────────────────────────────────────────────

// Die Formulare von wp-login.php und vom Portal ([pmp-user-…], z. B. auf
// /projektboard/) haben unterschiedliche Feld-IDs.
const FIND_FORM = `
  var u = document.getElementById('user_login') || document.getElementById('pmp-user-login');
  var p = document.getElementById('user_pass') || document.getElementById('pmp-user-pass');
  var form = u && p && p.form && p.form === u.form ? p.form : null;`;

async function handleLogin(wc) {
  const url = wc.getURL();
  if (!isSiteUrl(url, siteUrl())) return;
  const hasLoginForm = await wc.executeJavaScript(`(function(){${FIND_FORM} return !!form; })()`, true);

  const step = loginStep({ url, hasLoginForm, enabled: !!store.get('autoLoginEnabled'), pendingLogin, autoSubmitted });
  const entered = pendingLogin;
  pendingLogin = null;
  autoSubmitted = false;

  if (step === 'forget') credentials.clearCredentials();
  if (step === 'save') await credentials.saveCredentials(entered);
  if (step !== 'fill') return;

  const creds = await credentials.getCredentials(new URL(url).origin);
  if (!creds || wc.isDestroyed() || wc.getURL() !== url) return;
  autoSubmitted = true;
  await wc.executeJavaScript(`(function(){${FIND_FORM}
    if (!form || location.origin !== ${JSON.stringify(new URL(url).origin)}) return;
    u.value = ${JSON.stringify(creds.username)};
    p.value = ${JSON.stringify(creds.password)};
    var r = document.getElementById('rememberme') || document.getElementById('pmp-rememberme');
    if (r) r.checked = true;
    HTMLFormElement.prototype.submit.call(form);
  })()`, true);
}

// Von Hand abgesendetes Anmeldeformular (Meldung aus preload.js).
function onLoginSubmitted(event, data) {
  if (!isFromSite(event) || !store.get('autoLoginEnabled')) return;
  const origin = new URL(event.senderFrame.url).origin;
  if (!origin.startsWith('https:') || !data || typeof data.username !== 'string' || typeof data.password !== 'string') return;
  pendingLogin = { username: data.username, password: data.password, origin };
}

// Nach dem Abmelden gehört auch die Darstellung nicht mehr zum Konto.
function forgetAccount() {
  credentials.clearCredentials();
  theme.set('light');
}

async function logout() {
  await getSession().clearStorageData({ storages: ['cookies'] });
  forgetAccount();
  pendingLogin = null;
  open();
}

// ── Ansicht ───────────────────────────────────────────────────

function init(injected) {
  helpers = Object.assign(helpers, injected);
}

function create(win) {
  setupSession();
  view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
      partition: PERSIST_PARTITION
    }
  });
  // Bis zur ersten Seite in der gewählten Darstellung, danach Weiß wie im Browser
  // (Seiten ohne eigenen Hintergrund haben schwarze Schrift).
  view.setBackgroundColor(theme.colors().background);
  win.contentView.addChildView(view);
  const wc = view.webContents;
  wc.once('did-finish-load', () => { if (view) view.setBackgroundColor('#ffffff'); });
  wc.on('page-title-updated', (_e, title) => helpers.onTitle(title));
  guardNavigation(wc, false);
  attachLoadState(wc);
  open();
}

function onMainWindowClosed() {
  clearRetry();
  load.failed = false;
  view = null;
}

// Nach geänderter Serveradresse.
function applySiteUrl(oldUrl) {
  // Zugangsdaten gelten nur für den bisherigen Server.
  if (oldUrl && !isSiteUrl(siteOrigin(siteUrl()), oldUrl)) credentials.clearCredentials();
  pendingLogin = null;
  if (view) open();
}

module.exports = {
  init,
  create,
  open,
  retry,
  logout,
  loadUrl,
  applySiteUrl,
  onLoginSubmitted,
  onMainWindowClosed,
  getView: () => view,
  getWebContents: () => (view && !view.webContents.isDestroyed() ? view.webContents : null),
  getState: () => ({ failed: load.failed, detail: load.detail, url: siteUrl(), nextRetryAt: load.nextRetryAt }),
};
