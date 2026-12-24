const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createConfigFile } = require('../lib/config-file');
const { pickSettings } = require('../lib/settings');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'config.json');
}
const open = (file) => createConfigFile(file, { siteUrl: '', sound: true });

test('Einstellungen älterer Versionen bleiben erhalten', (t) => {
  const file = setup(t);
  fs.writeFileSync(file, JSON.stringify({ siteUrl: 'https://firma.test', setupCompleted: true, unbekannt: 1 }));
  const c = open(file);
  assert.equal(c.get('siteUrl'), 'https://firma.test');
  assert.equal(c.get('sound'), true);
  c.set('sound', false);
  assert.deepEqual(open(file).load(), { siteUrl: 'https://firma.test', sound: false, setupCompleted: true, unbekannt: 1 });
  assert.equal(c.takeProblem(), '');
});

test('B345: beschädigte Datei wird aus der Sicherung wiederhergestellt', (t) => {
  const file = setup(t);
  open(file).save({ siteUrl: 'https://firma.test' });
  fs.writeFileSync(file, fs.readFileSync(file, 'utf-8').slice(0, 20));
  const c = open(file);
  assert.equal(c.get('siteUrl'), 'https://firma.test');
  assert.equal(c.takeProblem(), 'restored');
  assert.equal(c.takeProblem(), '');
  assert.ok(fs.existsSync(file + '.defekt'));
});

test('B345: ohne Sicherung wird der Verlust gemeldet, gelöschte Datei = neue Einrichtung', (t) => {
  const file = setup(t);
  fs.writeFileSync(file, '');
  assert.equal(open(file).takeProblem(), 'reset');
  open(file).save({ siteUrl: 'x' });
  fs.unlinkSync(file);
  const c = open(file);
  assert.equal(c.get('siteUrl'), '');
  assert.equal(c.takeProblem(), '');
});

test('B345: Abbruch beim Schreiben lässt die alte Datei unversehrt', (t) => {
  const file = setup(t);
  open(file).save({ siteUrl: 'alt' });
  const broken = { ...fs, writeSync: (fd, text) => { fs.writeSync(fd, text.slice(0, 5)); throw new Error('Absturz'); } };
  assert.throws(() => createConfigFile(file, {}, broken).save({ siteUrl: 'neu' }));
  assert.equal(open(file).get('siteUrl'), 'alt');
});

test('nur bekannte Einstellungen mit passendem Typ werden übernommen', () => {
  assert.deepEqual(pickSettings({ siteUrl: 'a', autoStart: true, threecxPopupSeconds: NaN, openFilesLocally: 'ja', authorLogin: 'x', _platform: 'linux' }), { siteUrl: 'a', autoStart: true });
  assert.deepEqual(pickSettings(null), {});
});
