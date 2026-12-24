const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { sanitizeFilename, uniquePath, canAutoOpen } = require('../lib/downloads');

test('B096: vorhandene Datei wird nicht überschrieben', () => {
  const taken = new Set(['/d/rechnung.pdf', '/d/rechnung (1).pdf', '/d/.env'].map((p) => path.normalize(p)));
  const next = (name) => uniquePath('/d', name, (p) => taken.has(p));
  assert.equal(next('neu.pdf'), path.normalize('/d/neu.pdf'));
  assert.equal(next('rechnung.pdf'), path.normalize('/d/rechnung (2).pdf'));
  assert.equal(next('.env'), path.normalize('/d/.env (1)'));
});

test('Dateiname kann den Ordner nicht verlassen', () => {
  assert.equal(sanitizeFilename('../../.bashrc'), '.bashrc');
  assert.equal(sanitizeFilename('..\\..\\x.pdf'), 'x.pdf');
  assert.equal(sanitizeFilename('..'), 'Download');
  assert.equal(sanitizeFilename('CON.pdf'), '_CON.pdf');
  assert.equal(sanitizeFilename('a.exe. '), 'a.exe');
  assert.equal(sanitizeFilename('Angebot\u202efdp.exe'), 'Angebotfdp.exe');
});

test('B251: nur Dokumente werden automatisch geöffnet', () => {
  for (const f of ['a.pdf', 'A.PDF', 'b.docx', 'c.xlsx', 'bild.jpeg']) assert.ok(canAutoOpen(f), f);
  for (const f of ['Angebot.pdf.bat', 'x.exe', 'x.js', 'x.lnk', 'x.html', 'x.svg', 'x.docm', 'x.command', 'x.scr', 'x', 'x.', 'x.pdf ']) assert.equal(canAutoOpen(f), false, f);
});
