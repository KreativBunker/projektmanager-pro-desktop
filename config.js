(async function () {
  const config = await window.pmpSettings.getConfig();

  const elUrl = document.getElementById('siteUrl');
  const elPath = document.getElementById('downloadPath');
  const elSynology = document.getElementById('synologyDrivePath');
  const elOpen = document.getElementById('openFilesLocally');
  const elAutoStart = document.getElementById('autoStart');
  const elNotifications = document.getElementById('notificationsEnabled');
  const elNotificationSound = document.getElementById('notificationSoundEnabled');
  const elAutoLogin = document.getElementById('autoLoginEnabled');
  const elAutoLoginHint = document.getElementById('autoLoginHint');
  const elStatus = document.getElementById('status');
  const btnDir = document.getElementById('btnSelectDir');
  const btnSynology = document.getElementById('btnSelectSynology');
  const btnClearCreds = document.getElementById('btnClearCreds');
  const btnSave = document.getElementById('btnSave');
  const btnSaveAnyway = document.getElementById('btnSaveAnyway');
  const btnTestKey = document.getElementById('btnTestKey');
  const elKeyStatus = document.getElementById('keyStatus');

  // 3CX-Felder
  const elThreecxEnabled = document.getElementById('threecxEnabled');
  const elThreecxUrl = document.getElementById('threecxUrl');
  const elThreecxApiKey = document.getElementById('threecxApiKey');
  const elThreecxPopupSeconds = document.getElementById('threecxPopupSeconds');
  const elThreecxAllowMedia = document.getElementById('threecxAllowMedia');
  const elThreecxFields = document.getElementById('threecxFields');

  // Populate current values
  elUrl.value = config.siteUrl || '';
  elPath.value = config.downloadPath || '';
  elSynology.value = config.synologyDrivePath || '';
  elOpen.checked = config.openFilesLocally !== false;
  elAutoStart.checked = !!config.autoStart;
  document.getElementById('autoStartRow').hidden = config._platform === 'linux';
  elNotifications.checked = config.notificationsEnabled !== false;
  elNotificationSound.checked = config.notificationSoundEnabled !== false;
  elAutoLogin.checked = !!config.autoLoginEnabled;

  // 3CX-Werte
  elThreecxEnabled.checked = !!config.threecxEnabled;
  elThreecxUrl.value = config.threecxUrl || '';
  elThreecxApiKey.value = config.threecxApiKey || '';
  elThreecxPopupSeconds.value = config.threecxPopupSeconds != null ? String(config.threecxPopupSeconds) : '60';
  elThreecxAllowMedia.checked = config.threecxMicrophone !== false;

  function refreshThreecxFields() {
    elThreecxFields.style.display = elThreecxEnabled.checked ? 'block' : 'none';
  }
  refreshThreecxFields();
  elThreecxEnabled.addEventListener('change', refreshThreecxFields);

  // Disable auto-login toggle if OS keychain/safeStorage isn't available.
  try {
    const available = await window.pmpSettings.credentials.available();
    if (!available) {
      elAutoLogin.checked = false;
      elAutoLogin.disabled = true;
      elAutoLoginHint.textContent = 'Automatisches Anmelden ist auf diesem System nicht verfügbar (kein sicherer Schlüsselbund vorhanden).';
    }
  } catch (_) {}

  async function refreshClearCredsButton() {
    try {
      const has = await window.pmpSettings.credentials.has();
      btnClearCreds.style.display = has ? 'block' : 'none';
    } catch (_) {
      btnClearCreds.style.display = 'none';
    }
  }
  refreshClearCredsButton();

  btnClearCreds.addEventListener('click', async () => {
    await window.pmpSettings.credentials.clear();
    refreshClearCredsButton();
    elStatus.textContent = 'Zugangsdaten entfernt.';
    elStatus.className = 'status success';
  });

  // If user disables auto-login, wipe any stored credentials immediately.
  elAutoLogin.addEventListener('change', async () => {
    if (!elAutoLogin.checked) {
      await window.pmpSettings.credentials.clear();
      refreshClearCredsButton();
    }
  });

  btnDir.addEventListener('click', async () => {
    const dir = await window.pmpSettings.selectDirectory();
    if (dir) elPath.value = dir;
  });

  btnSynology.addEventListener('click', async () => {
    const dir = await window.pmpSettings.selectDirectory();
    if (dir) elSynology.value = dir;
  });

  btnTestKey.addEventListener('click', async () => {
    btnTestKey.disabled = true;
    elKeyStatus.className = 'status-inline';
    elKeyStatus.textContent = 'Wird geprüft…';
    const res = await window.pmpSettings.testApiKey(elUrl.value.trim(), elThreecxApiKey.value.trim());
    elKeyStatus.className = 'status-inline ' + (res.ok ? 'success' : 'error');
    elKeyStatus.textContent = res.ok ? 'API-Key ist gültig.' : res.error;
    btnTestKey.disabled = false;
  });

  function showStatus(text, kind) {
    elStatus.textContent = text;
    elStatus.className = 'status' + (kind ? ' ' + kind : '');
  }

  // Neue Serveradresse vor dem Speichern prüfen. true = speichern.
  async function checkSiteUrl() {
    if (elUrl.value.trim() === (config.siteUrl || '')) return true;
    showStatus('Verbindung wird getestet…');
    const res = await window.pmpSettings.testConnection(elUrl.value.trim());
    if (res.ok && !res.insecure) {
      elUrl.value = res.url;
      return true;
    }
    showStatus(res.ok
      ? 'Die Adresse ist unverschlüsselt (http). Passwörter und Daten wären im Netzwerk lesbar.'
      : res.message, 'error');
    btnSaveAnyway.hidden = !res.canContinue;
    return false;
  }

  elUrl.addEventListener('input', () => { btnSaveAnyway.hidden = true; });

  btnSave.addEventListener('click', async () => {
    btnSaveAnyway.hidden = true;
    if (!elUrl.value.trim()) {
      showStatus('Bitte geben Sie eine URL ein.', 'error');
      return;
    }
    btnSave.disabled = true;
    try {
      if (await checkSiteUrl()) await save();
    } finally {
      btnSave.disabled = false;
    }
  });

  btnSaveAnyway.addEventListener('click', () => {
    btnSaveAnyway.hidden = true;
    save();
  });

  async function save() {
    showStatus('Wird gespeichert…');
    try {
      // Mindestens 60 Sekunden: das Popup soll frühestens nach 1 Minute
      // ausblenden (gilt nur für nicht angenommene Anrufe).
      let popupSecs = parseInt(elThreecxPopupSeconds.value, 10);
      if (isNaN(popupSecs) || popupSecs < 60) popupSecs = 60;
      await window.pmpSettings.saveConfig({
        siteUrl: elUrl.value.trim(),
        autoStart: elAutoStart.checked,
        downloadPath: elPath.value,
        synologyDrivePath: elSynology.value,
        openFilesLocally: elOpen.checked,
        notificationsEnabled: elNotifications.checked,
        notificationSoundEnabled: elNotificationSound.checked,
        autoLoginEnabled: elAutoLogin.checked,
        threecxEnabled: elThreecxEnabled.checked,
        threecxUrl: elThreecxUrl.value.trim(),
        threecxApiKey: elThreecxApiKey.value.trim(),
        threecxPopupSeconds: popupSecs,
        threecxMicrophone: elThreecxAllowMedia.checked
      });
      showStatus('Gespeichert! App wird geladen…', 'success');
      setTimeout(() => window.close(), 800);
    } catch (e) {
      showStatus('Fehler beim Speichern: ' + e.message, 'error');
    }
  }

  // Allow Enter key in URL field
  elUrl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnSave.click();
  });
})();
