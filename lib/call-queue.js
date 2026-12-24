// Anrufliste des Anrufer-Popups: jeder Anruf behält seinen eigenen Entwurf
// (Notiz, Name …). Läuft im Popup (window.CallQueue) und in den Tests (require).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CallQueue = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_CALLS = 8;

  function isDirty(call) {
    const fields = (call.draft && call.draft.fields) || {};
    return Object.keys(fields).some((id) => String(fields[id] || '').trim() !== '');
  }

  // Muss der Anruf erhalten bleiben, wenn ein neuer hereinkommt?
  function isKept(call) {
    return !call.saved && (isDirty(call) || call.answered);
  }

  function create() {
    let calls = [];
    let activeKey = null;

    const find = (key) => calls.find((c) => c.callKey === key) || null;

    // Neuer Anruf. Wird gerade ein anderer dokumentiert oder geführt, bleibt
    // dieser vorn und der neue erscheint nur als Reiter. → true, wenn gewechselt.
    function add(data) {
      const active = find(activeKey);
      const stay = !!active && isKept(active);
      if (active && !stay) calls = calls.filter((c) => c !== active);
      calls.push(Object.assign({}, data, { draft: null, answered: false, saved: false }));
      while (calls.length > MAX_CALLS) {
        const victim = calls.find((c) => c.callKey !== activeKey && c.callKey !== data.callKey && !isKept(c));
        if (!victim) break;
        calls = calls.filter((c) => c !== victim);
      }
      if (!stay) activeKey = data.callKey;
      return !stay;
    }

    function patch(key, values) {
      const call = find(key);
      if (call) Object.assign(call, values);
      return call;
    }

    function select(key) {
      if (find(key)) activeKey = key;
      return find(activeKey);
    }

    // Anruf erledigt: entfernen und den nächsten offenen zeigen (oder null).
    function remove(key) {
      calls = calls.filter((c) => c.callKey !== key);
      if (activeKey === key) activeKey = calls.length ? calls[calls.length - 1].callKey : null;
      return find(activeKey);
    }

    // Popup geschlossen: nur Anrufe mit ungespeicherten Eingaben behalten. Der
    // nächste Anruf steht dann wieder vorn, die Entwürfe daneben als Reiter.
    function close() {
      calls = calls.filter((c) => !c.saved && isDirty(c));
      activeKey = null;
      return calls.length;
    }

    return {
      add, patch, select, remove, close, find,
      active: () => find(activeKey),
      list: () => calls.slice(),
      hasKept: () => calls.some(isKept),
    };
  }

  return { create, isDirty };
});
