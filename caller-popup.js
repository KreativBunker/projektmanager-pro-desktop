(function () {
  const bodyEl = document.getElementById('body');
  const footerEl = document.getElementById('footer');
  const tabsEl = document.getElementById('callTabs');
  const announceEl = document.getElementById('announce');
  const bannerEl = document.getElementById('answeredBanner');
  document.getElementById('btnClose').addEventListener('click', () => window.callerPopup.close());

  // Jeder Anruf behält seine Eingaben; ein neuer Anruf ersetzt keine begonnene
  // Notiz, sondern erscheint daneben als Reiter (Regeln in lib/call-queue.js).
  const queue = window.CallQueue.create();
  let current = null;       // gerade angezeigter Anruf aus der Liste
  let interacted = false;
  let contactCustomer = null; // gewählte Firma für „Als Ansprechpartner speichern“
  let searchTimer = null;
  let searchSeq = 0;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // Erste Interaktion -> Auto-Ausblenden abbrechen. Wer den Anruf annimmt und
  // ihn dokumentiert, klickt/scrollt/tippt im Popup; ein bloßes Überfahren mit
  // der Maus zählt bewusst NICHT, damit das Popup bei Nicht-Annahme weiterhin
  // automatisch verschwindet.
  function markInteracted() {
    if (interacted) return;
    interacted = true;
    window.callerPopup.keepOpen();
  }

  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => {
    window.addEventListener(ev, markInteracted, { passive: true });
  });

  // ── Entwurf je Anruf ──

  const DRAFT_FIELDS = ['noteInput', 'nameInput', 'ctCustomerSearch', 'ctFirst', 'ctLast'];

  // Eingaben der sichtbaren Maske am Anruf festhalten.
  function storeDraft() {
    if (!current) return;
    const old = current.draft || { fields: {} };
    const draft = Object.assign({}, old, { fields: Object.assign({}, old.fields), contactCustomer });
    DRAFT_FIELDS.forEach((id) => {
      const el = document.getElementById(id);
      // Aus der Telefonanlage vorbelegte Namen sind keine Eingabe.
      if (el) draft.fields[id] = el.value === el.defaultValue ? '' : el.value;
    });
    const project = document.getElementById('projSelect');
    if (project) draft.project = project.value;
    const position = document.getElementById('ctPosition');
    if (position) draft.position = position.value;
    const details = document.getElementById('addContact');
    if (details) draft.contactOpen = details.open;
    current.draft = draft;
  }

  function restoreDraft() {
    const draft = current.draft;
    if (!draft) return;
    DRAFT_FIELDS.forEach((id) => {
      const el = document.getElementById(id);
      if (el && draft.fields[id]) el.value = draft.fields[id];
    });
    const project = document.getElementById('projSelect');
    if (project && draft.project != null) project.value = draft.project;
    const position = document.getElementById('ctPosition');
    if (position && draft.position) position.value = draft.position;
    const details = document.getElementById('addContact');
    if (details && draft.contactOpen) details.open = true;
    contactCustomer = draft.contactCustomer || null;
  }

  // Maske neu aufbauen, ohne Eingaben, Cursor oder Fokus zu verlieren.
  function refresh() {
    const focused = document.activeElement;
    const focusId = focused && focused.id;
    const range = focused && focused.selectionStart != null ? [focused.selectionStart, focused.selectionEnd] : null;
    storeDraft();
    render();
    const el = focusId && document.getElementById(focusId);
    if (el && el !== document.activeElement) {
      el.focus();
      if (range && el.setSelectionRange) el.setSelectionRange(range[0], range[1]);
    }
  }

  function show(call) {
    storeDraft();
    current = call;
    render();
  }

  // ── Reiter bei mehreren Anrufen ──

  function callLabel(call) {
    const m = selectedMatch(call);
    return (m && (m.firma || m.name)) || call.displayName || call.phoneNumber || 'Unbekannt';
  }

  function renderTabs() {
    const calls = queue.list();
    tabsEl.hidden = calls.length < 2;
    tabsEl.innerHTML = tabsEl.hidden ? '' : calls.map((c) => {
      const active = c === current;
      const mark = !active && window.CallQueue.isDirty(c) ? ' (Notiz offen)' : '';
      return '<button type="button" role="tab" class="call-tab" data-key="' + c.callKey + '" aria-selected="' + active + '" tabindex="' + (active ? 0 : -1) + '">' +
        esc(callLabel(c)) + mark + '</button>';
    }).join('');
  }

  tabsEl.addEventListener('click', (e) => {
    const tab = e.target.closest('.call-tab');
    if (tab) show(queue.select(Number(tab.dataset.key)));
  });
  tabsEl.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const calls = queue.list();
    const next = calls[(calls.indexOf(current) + (e.key === 'ArrowRight' ? 1 : -1) + calls.length) % calls.length];
    e.preventDefault();
    show(queue.select(next.callKey));
    tabsEl.querySelector('[aria-selected="true"]').focus();
  });

  // ── Meldungen vom Hauptprozess ──

  window.callerPopup.onCall((data) => {
    storeDraft();
    const switched = queue.add(data);
    announceEl.textContent = 'Eingehender Anruf: ' + (data.displayName || data.phoneNumber || 'Unbekannt');
    if (switched) {
      interacted = false;
      current = queue.active();
      render();
    } else {
      renderTabs();
      const status = document.getElementById('callStatus');
      if (status) setStatus('Neuer Anruf: ' + callLabel(data) + ' – oben als Reiter. Ihre Eingaben bleiben erhalten.', '');
    }
    // Offene Notizen nicht mit dem unbeantworteten neuen Anruf ausblenden.
    if (queue.hasKept()) window.callerPopup.keepOpen();
  });

  window.callerPopup.onUpdate((data) => {
    const call = queue.patch(data.callKey, data);
    if (!call) return;
    if (call === current) refresh();
    else renderTabs();
    if (call.saveWhenReady && !call.loading) {
      call.saveWhenReady = false;
      if (call !== current) return;
      if (call.ambiguous) setStatus('Bitte den Kontakt auswählen und dann speichern.', '');
      else onSave();
    }
  });

  // Vom Hauptprozess gemeldete Annahme (3CX-Status) -> dauerhaft offen halten.
  window.callerPopup.onAnswered((callKey) => {
    const call = queue.patch(callKey, { answered: true });
    if (call && call === current) { interacted = true; bannerEl.hidden = false; }
  });

  window.callerPopup.onHidden(() => {
    storeDraft();
    window.callerPopup.reportDrafts(queue.close());
    current = null;
    bodyEl.innerHTML = '';
    footerEl.innerHTML = '';
    renderTabs();
  });

  window.callerPopup.onShowDrafts(() => {
    const calls = queue.list();
    if (!current && calls.length) show(queue.select(calls[calls.length - 1].callKey));
  });

  // Gespeicherten Anruf abschließen: nächsten offenen zeigen oder schließen.
  function finishCall(call) {
    if (call === current) storeDraft();
    const wasCurrent = call === current;
    const next = queue.remove(call.callKey);
    if (!wasCurrent) { renderTabs(); return; }
    current = null;
    if (next) show(next);
    else window.callerPopup.close();
  }

  function setStatus(msg, kind) {
    const el = document.getElementById('callStatus');
    if (el) { el.textContent = msg || ''; el.className = 'status' + (kind ? ' ' + kind : ''); }
  }

  // Zugeordneter Kontakt: von Hand gewählt oder der (eindeutige) erste Treffer.
  function selectedMatch(call) {
    const matches = (call.lookup && call.lookup.matches) || [];
    if (call.matchId != null) return matches.find((x) => String(x.customer_id) === String(call.matchId)) || null;
    return call.ambiguous ? null : (matches[0] || null);
  }

  function render() {
    contactCustomer = null;
    bannerEl.hidden = !current.answered;
    renderTabs();
    const phoneNumber = current.phoneNumber || '';
    const displayName = current.displayName || '';
    const lookup = current.lookup || { matches: [] };
    const matches = lookup.matches || [];
    const m = selectedMatch(current);
    const undecided = !m && matches.length > 0;

    bodyEl.classList.toggle('unknown', !m);

    let html = '';
    if (current.lookupError) html += '<div class="lookup-error" role="alert">' + esc(current.lookupError) + '</div>';
    const picker = matches.length > 1
      ? '<div class="field"><label for="matchSelect">' + (current.ambiguous ? 'Mehrere Kontakte passen zu dieser Nummer' : 'Weitere Kontakte mit ähnlicher Nummer') + '</label><select id="matchSelect">' +
        (m ? '' : '<option value="">— bitte wählen —</option>') +
        matches.map((x) => '<option value="' + esc(x.customer_id) + '"' + (x === m ? ' selected' : '') + '>' +
          esc([x.firma, x.name !== x.firma ? x.name : '', x.contact_name !== x.name ? x.contact_name : ''].filter(Boolean).join(' · ') || ('Kunde #' + x.customer_id)) + '</option>').join('') +
        '</select></div>'
      : '';
    if (m) {
      html += '<div class="name">' + esc(m.name || displayName || 'Kontakt') + '</div>';
      if (m.firma) html += '<div class="firma">' + esc(m.firma) + '</div>';
      html += '<div class="meta">Nummer: <span class="num">' + esc(phoneNumber || m.phone || '') + '</span></div>';
      if (m.contact_name) html += '<span class="contact-tag">Ansprechpartner: ' + esc(m.contact_name) + '</span>';
      html += picker;

      const projects = m.projects || [];
      if (projects.length) {
        const sel = current.matchedProject;
        // Standard "— kein Projekt —": Zuordnung erfolgt bewusst. Ohne Auswahl
        // erscheint der Anruf nur im globalen Aktivitäten-Panel; mit Auswahl
        // zusätzlich im Projekt-Feed.
        html += '<div class="field"><label for="projSelect">Projekt (optional)</label><select id="projSelect">';
        html += '<option value="">— kein Projekt —</option>';
        projects.forEach((p) => {
          const selected = (sel != null && String(sel) === String(p.id)) ? ' selected' : '';
          html += '<option value="' + esc(p.id) + '"' + selected + '>' + esc(p.title || ('Projekt #' + p.id)) + '</option>';
        });
        html += '</select></div>';
      } else {
        html += '<div class="field"><div class="caption">Projekt</div><div class="small">Kein aktives Projekt – Anruf erscheint im Aktivitäten-Panel und kann dort später zugeordnet werden.</div></div>';
      }
    } else {
      html += '<div class="name">' + esc(displayName || 'Unbekannter Anrufer') + '</div>';
      const hint = current.loading ? 'Kundendaten werden geladen…'
        : current.lookupError ? 'Kundendaten nicht verfügbar'
        : undecided ? 'Kontakt nicht eindeutig' : 'Kein Kontakt gefunden';
      html += '<div class="firma">' + hint + '</div>';
      html += '<div class="meta">Nummer: <span class="num">' + esc(phoneNumber) + '</span></div>';
      html += picker;
      html += '<div class="field"><label for="nameInput">Name (optional)</label><input type="text" id="nameInput" placeholder="Name des Anrufers"></div>';
      if (!current.loading && !undecided) html += renderContactSection(displayName);
    }

    // Letzter dokumentierter Anrufgrund – an der Nummer erkannt, daher auch bei
    // unbekannten Anrufern sichtbar, sofern dieselbe Nummer schon einmal mit
    // Anliegen erfasst wurde.
    const lastCall = lookup.last_call;
    if (lastCall && lastCall.note) {
      html += '<div class="last-reason">';
      html += '<div class="last-reason-label">Letzter Anrufgrund</div>';
      html += '<div class="last-reason-text">' + esc(lastCall.note) + '</div>';
      const meta = [];
      if (lastCall.date) meta.push(lastCall.date);
      if (lastCall.author) meta.push('dokumentiert von ' + lastCall.author);
      if (meta.length) html += '<div class="last-reason-meta">' + esc(meta.join(' · ')) + '</div>';
      html += '</div>';
    }

    html += '<div class="field"><label for="noteInput">Anliegen / Notiz</label><textarea id="noteInput" placeholder="Was wollte der Anrufer?"></textarea></div>';
    html += '<div class="status" id="callStatus" role="status"></div>';
    bodyEl.innerHTML = html;
    if (!m) bindContactSection();
    restoreDraft();
    const matchSelect = document.getElementById('matchSelect');
    if (matchSelect) matchSelect.addEventListener('change', () => { current.matchId = matchSelect.value || null; refresh(); });

    // Footer
    if (m) {
      footerEl.innerHTML =
        '<button class="btn btn-secondary" id="btnCustomer">Kunde öffnen</button>' +
        '<button class="btn btn-primary" id="btnSave">Speichern</button>';
      const c = document.getElementById('btnCustomer');
      if (c) c.addEventListener('click', () => { if (m.customer_url) window.callerPopup.openUrl(m.customer_url); });
    } else {
      footerEl.innerHTML =
        '<button class="btn btn-secondary" id="btnCreate">Kunde anlegen</button>' +
        '<button class="btn btn-primary" id="btnSave">Speichern</button>';
      const cr = document.getElementById('btnCreate');
      const createUrl = current.createCustomerUrl;
      if (cr) cr.addEventListener('click', () => { if (createUrl) window.callerPopup.openUrl(createUrl); });
    }

    // Interaktion erkennen (Auto-Hide abbrechen)
    bodyEl.querySelectorAll('input, textarea, select').forEach((el) => {
      el.addEventListener('focus', markInteracted);
      el.addEventListener('input', markInteracted);
    });

    const saveBtn = document.getElementById('btnSave');
    if (saveBtn) saveBtn.addEventListener('click', onSave);
  }

  // ── Unbekannter Anrufer: Nummer als Ansprechpartner bei einer Firma hinterlegen ──

  // Von 3CX gelieferter Anzeigename, sofern es nicht bloß die Nummer ist.
  function nameFromDisplay(displayName) {
    const n = String(displayName || '').trim();
    return /[a-zäöüß]/i.test(n) ? n : '';
  }

  function splitName(full) {
    const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { first: '', last: '' };
    if (parts.length === 1) return { first: '', last: parts[0] };
    return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
  }

  function renderContactSection(displayName) {
    const n = splitName(nameFromDisplay(displayName));
    let html = '<details class="add-contact" id="addContact">';
    html += '<summary>Als Ansprechpartner bei einer Firma speichern</summary>';
    html += '<div class="field"><label for="ctCustomerSearch">Firma / Kunde</label>';
    html += '<input type="text" id="ctCustomerSearch" placeholder="Firma suchen…" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="ctCustomerResults">';
    html += '<div class="search-results" id="ctCustomerResults" role="listbox" aria-label="Gefundene Firmen" hidden></div></div>';
    html += '<div class="field-row">';
    html += '<div class="field"><label for="ctFirst">Vorname</label><input type="text" id="ctFirst" value="' + esc(n.first) + '"></div>';
    html += '<div class="field"><label for="ctLast">Nachname</label><input type="text" id="ctLast" value="' + esc(n.last) + '"></div>';
    html += '</div>';
    html += '<div class="field"><label for="ctPosition">Position</label><select id="ctPosition">';
    html += '<option value="mitarbeiter">Mitarbeiter</option><option value="gf">Geschäftsführung</option></select></div>';
    html += '<button type="button" class="btn btn-primary btn-inline" id="btnAddContact">Ansprechpartner speichern</button>';
    html += '</details>';
    return html;
  }

  function bindContactSection() {
    const search = document.getElementById('ctCustomerSearch');
    const results = document.getElementById('ctCustomerResults');
    const addBtn = document.getElementById('btnAddContact');
    if (!search || !results) return;

    // Vor- und Nachname aus dem Namensfeld übernehmen, solange noch nichts eingetragen ist.
    const details = document.getElementById('addContact');
    if (details) details.addEventListener('toggle', () => {
      if (!details.open) return;
      markInteracted();
      const ni = document.getElementById('nameInput');
      const first = document.getElementById('ctFirst');
      const last = document.getElementById('ctLast');
      if (ni && ni.value.trim() && first && last && !first.value && !last.value) {
        const n = splitName(ni.value);
        first.value = n.first;
        last.value = n.last;
      }
      if (!contactCustomer) search.focus();
    });

    let options = [];
    let highlighted = -1;

    function closeResults() {
      clearTimeout(searchTimer);
      searchSeq++; // noch laufende Suche verwerfen
      results.hidden = true;
      results.innerHTML = '';
      options = [];
      highlighted = -1;
      search.setAttribute('aria-expanded', 'false');
      search.removeAttribute('aria-activedescendant');
    }

    function highlight(index) {
      highlighted = index;
      options.forEach((el, i) => el.setAttribute('aria-selected', String(i === index)));
      if (options[index]) {
        search.setAttribute('aria-activedescendant', options[index].id);
        options[index].scrollIntoView({ block: 'nearest' });
      }
    }

    function choose(item) {
      contactCustomer = { id: parseInt(item.getAttribute('data-id'), 10), name: item.getAttribute('data-label') || '' };
      search.value = contactCustomer.name;
      closeResults();
    }

    search.addEventListener('keydown', (e) => {
      if (results.hidden) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation(); // Esc schließt erst die Liste, dann das Popup
        closeResults();
      } else if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        highlight(highlighted < 0 ? (step > 0 ? 0 : options.length - 1) : (highlighted + step + options.length) % options.length);
      } else if (e.key === 'Enter' && options[highlighted]) {
        e.preventDefault();
        choose(options[highlighted]);
      }
    });

    search.addEventListener('input', () => {
      contactCustomer = null;
      const term = search.value.trim();
      clearTimeout(searchTimer);
      if (term.length < 2) { closeResults(); return; }
      searchTimer = setTimeout(async () => {
        const seq = ++searchSeq;
        const res = await window.callerPopup.searchCustomers(term);
        if (seq !== searchSeq) return;
        const list = (res && res.customers) || [];
        if (!res || !res.ok) {
          results.innerHTML = '<div class="search-none" role="alert">Suche fehlgeschlagen. ' + esc((res && res.error) || '') + '</div>';
        } else if (!list.length) {
          results.innerHTML = '<div class="search-none" role="alert">Keine Treffer</div>';
        } else {
          results.innerHTML = list.map((c, i) =>
            '<div class="search-result" role="option" id="ctOption' + i + '" aria-selected="false" data-id="' + esc(c.id) + '" data-label="' + esc(c.name || c.firma || ('Kunde #' + c.id)) + '">' +
            esc(c.name || c.firma || ('Kunde #' + c.id)) + '</div>').join('');
        }
        options = Array.from(results.querySelectorAll('.search-result'));
        highlighted = -1;
        results.hidden = false;
        search.setAttribute('aria-expanded', 'true');
        search.removeAttribute('aria-activedescendant');
      }, 250);
    });

    results.addEventListener('click', (e) => {
      const item = e.target.closest('.search-result');
      if (item) choose(item);
    });

    if (addBtn) addBtn.addEventListener('click', async () => {
      markInteracted();
      addBtn.disabled = true;
      const call = current;
      const match = await addContact();
      addBtn.disabled = false;
      if (!match || call !== current) return;
      refresh();
      setStatus('Ansprechpartner gespeichert ✓', 'ok');
    });
  }

  function contactFormFilled() {
    const ids = ['ctCustomerSearch', 'ctFirst', 'ctLast'];
    return ids.some((id) => { const el = document.getElementById(id); return el && el.value.trim(); });
  }

  // Legt den Ansprechpartner an und schaltet den Anruf auf den nun bekannten
  // Kontakt um (Projektauswahl etc.). Liefert den Treffer (Format wie caller-lookup) oder null.
  async function addContact() {
    if (!contactCustomer) {
      setStatus('Bitte eine Firma aus der Suche wählen.', 'err');
      return null;
    }
    const first = (document.getElementById('ctFirst') || {}).value || '';
    const last = (document.getElementById('ctLast') || {}).value || '';
    const position = (document.getElementById('ctPosition') || {}).value || 'mitarbeiter';
    if (!first.trim() && !last.trim()) {
      setStatus('Bitte den Namen des Ansprechpartners eintragen.', 'err');
      return null;
    }
    setStatus('Speichere Ansprechpartner…', '');
    const call = current;
    const res = await window.callerPopup.addContact(call.callKey, {
      customer_id: contactCustomer.id,
      phone: call.phoneNumber || '',
      first_name: first.trim(),
      last_name: last.trim(),
      position: position,
    });
    if (!res || !res.ok || !res.match) {
      if (call === current) setStatus('Ansprechpartner konnte nicht gespeichert werden.' + (res && res.error ? ' (' + res.error + ')' : ''), 'err');
      return null;
    }
    call.lookup = Object.assign({}, call.lookup || {}, { found: true, matches: [res.match] });
    call.lookupError = '';
    call.ambiguous = false;
    call.matchId = null;
    if (call === current) storeDraft();
    ['ctCustomerSearch', 'ctFirst', 'ctLast'].forEach((id) => { if (call.draft) call.draft.fields[id] = ''; });
    return res.match;
  }

  async function onSave() {
    markInteracted();
    const call = current;
    if (call.loading) {
      call.saveWhenReady = true; // geht weiter, sobald die Kundendaten da sind
      setStatus('Kundendaten werden noch geladen – wird danach gespeichert…', '');
      return;
    }
    // Ausgefüllter, aber noch nicht gespeicherter Ansprechpartner: zuerst anlegen,
    // damit die Eingaben nicht verloren gehen.
    const details = document.getElementById('addContact');
    if (details && details.open && contactFormFilled()) {
      if (!(await addContact()) || call !== current) return;
      refresh();
    }
    storeDraft();
    const m = selectedMatch(call);
    const fields = call.draft.fields;

    // Leere Felder nicht mitsenden: Derselbe Anruf klingelt an mehreren Plätzen,
    // ein leeres Feld würde sonst die Notiz des Kollegen löschen.
    const payload = {};
    if ((fields.noteInput || '').trim()) payload.note = fields.noteInput.trim();
    if (m) {
      payload.matched_user_id = m.customer_id;
      if (call.draft.project) payload.matched_project_id = parseInt(call.draft.project, 10);
    } else if ((fields.nameInput || '').trim()) {
      payload.manual_name = fields.nameInput.trim();
    }

    const btn = document.getElementById('btnSave');
    btn.disabled = true;
    btn.textContent = 'Speichere…';
    setStatus('', '');

    const res = await window.callerPopup.saveNote(call.callKey, payload);
    if (res && res.ok) {
      call.saved = true;
      if (call === current) {
        setStatus('Gespeichert ✓', 'ok');
        document.getElementById('btnSave').textContent = 'Gespeichert';
      }
      setTimeout(() => finishCall(call), 1200);
    } else if (call === current) {
      setStatus('Speichern fehlgeschlagen.' + (res && res.error ? ' (' + res.error + ')' : ''), 'err');
      const again = document.getElementById('btnSave');
      again.disabled = false;
      again.textContent = 'Speichern';
    }
  }

  // Esc schließt das Popup; begonnene Notizen bleiben erhalten.
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) window.callerPopup.close();
  });
})();
