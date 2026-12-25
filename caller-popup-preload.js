const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (callback) => ipcRenderer.on(channel, (_event, data) => callback(data));

contextBridge.exposeInMainWorld('callerPopup', {
  // Neuer Anruf (sofort beim Klingeln, noch ohne Kundendaten).
  onCall: on('threecx:call'),
  // Nachgeladene Daten zu einem Anruf ({ callKey, … }).
  onUpdate: on('threecx:update'),
  // Der Anruf (callKey) wurde an diesem Platz angenommen – Popup bleibt offen.
  onAnswered: on('threecx:answered'),
  // Das Popup wurde ausgeblendet bzw. mit offenen Notizen wieder geöffnet.
  onHidden: on('threecx:hidden'),
  onShowDrafts: on('threecx:show-drafts'),
  // Navigiert das Hauptfenster zur übergebenen URL (Kunde/Projekt/Neuanlage) und schließt das Popup.
  openUrl: (url) => ipcRenderer.invoke('threecx:open-url', url),
  // Speichert Notiz/Name/Projekt zu einem Anruf.
  saveNote: (callKey, data) => ipcRenderer.invoke('threecx:save-note', callKey, data),
  // Kundensuche (Firma/Person) für „Als Ansprechpartner speichern“.
  searchCustomers: (q) => ipcRenderer.invoke('threecx:search-customers', q),
  // Hinterlegt die Anrufernummer als Ansprechpartner beim gewählten Kunden.
  addContact: (callKey, data) => ipcRenderer.invoke('threecx:add-contact', callKey, data),
  // Bricht das automatische Ausblenden ab (sobald der Nutzer interagiert).
  keepOpen: () => ipcRenderer.invoke('threecx:keep-open'),
  // Meldet die Anzahl der Anrufe mit ungespeicherter Notiz.
  reportDrafts: (count) => ipcRenderer.invoke('threecx:drafts', count),
  // Schließt (versteckt) das Popup.
  close: () => ipcRenderer.invoke('threecx:close-popup'),
});

// Hell oder Dunkel, wie im Portal gewählt (theme.js, theme-page.js).
contextBridge.exposeInMainWorld('pmpTheme', {
  initial: ipcRenderer.sendSync('theme:get'),
  onChange: (callback) => ipcRenderer.on('theme:changed', (_event, theme) => callback(theme)),
});
