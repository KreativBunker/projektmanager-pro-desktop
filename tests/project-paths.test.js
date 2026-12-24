const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveRelativeFolder, resolveFolder } = require('../lib/project-paths');

function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pmp-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const base = path.join(root, 'nas');
  fs.mkdirSync(path.join(base, 'Kunde', 'Projekt ä'), { recursive: true });
  fs.mkdirSync(path.join(base, 'Tool.app'));
  fs.writeFileSync(path.join(base, 'Kunde', 'start.sh'), '');
  fs.mkdirSync(path.join(root, 'nas-privat'));
  fs.writeFileSync(path.join(root, 'geheim.txt'), '');
  return { root, base };
}

test('B059: relativer Pfad bleibt im Projektordner', (t) => {
  const { base } = setup(t);
  const target = path.join(base, 'Kunde', 'Projekt ä');
  assert.deepEqual(resolveRelativeFolder(base, 'Kunde/Projekt ä'), { ok: true, path: target });
  assert.deepEqual(resolveRelativeFolder(base + '/', '/Kunde/Projekt ä/'), { ok: true, path: target });
  for (const rel of ['../../../../../bin', '../geheim.txt', '../nas-privat', 'Kunde/../../nas-privat', '//server/freigabe', '\\\\server\\freigabe']) {
    assert.equal(resolveRelativeFolder(base, rel).code, 'outside', rel);
  }
});

test('B059: nur Ordner, keine Dateien oder Programme', (t) => {
  const { base } = setup(t);
  assert.equal(resolveRelativeFolder(base, 'Kunde/start.sh').code, 'not-a-folder');
  assert.equal(resolveRelativeFolder(base, 'Tool.app').code, 'not-a-folder');
  assert.equal(resolveRelativeFolder(base, 'gibt/es/nicht').code, 'not-found');
  assert.equal(resolveRelativeFolder(base, 'a\0b').code, 'invalid');
  assert.equal(resolveRelativeFolder('', 'Kunde').code, 'no-base');
  assert.equal(resolveRelativeFolder(base + '-weg', 'Kunde').code, 'base-missing');
});

test('symbolische Verknüpfung nach außen wird abgelehnt', (t) => {
  const { root, base } = setup(t);
  fs.symlinkSync(path.join(root, 'nas-privat'), path.join(base, 'Kunde', 'raus'));
  assert.equal(resolveRelativeFolder(base, 'Kunde/raus').code, 'outside');
});

test('voller Pfad: direkt im Projektordner oder vom anderen Rechner umgerechnet', (t) => {
  const { root, base } = setup(t);
  const target = path.join(base, 'Kunde', 'Projekt ä');
  assert.equal(resolveFolder(base, target).path, target);
  assert.equal(resolveFolder(base, '/Users/Admin/SynologyDrive/nas/Kunde/Projekt ä').path, target);
  assert.equal(resolveFolder(base, 'smb://nas/freigabe/Kunde/Projekt ä').path, target);
  assert.equal(resolveFolder(base, 'C:\\Users\\x\\Kunde\\Projekt ä').path, target);
  assert.equal(resolveFolder(base, path.join(root, 'nas-privat')).ok, false);
  assert.equal(resolveFolder(base, '/x/../../nas-privat').ok, false);
});

// Windows-Regeln mit simuliertem Dateisystem, da die Tests überall laufen.
function winFs(dirs) {
  const touched = [];
  const find = (p) => dirs.find((d) => d.toLowerCase() === p.replace(/\\$/, '').toLowerCase());
  const realpathSync = (p) => { touched.push(p); const d = find(p); if (!d) throw new Error('ENOENT'); return d; };
  return { touched, fs: { realpathSync, statSync: () => ({ isDirectory: () => true }) } };
}

test('Windows: Laufwerke, Netzwerkpfade, Groß-/Kleinschreibung', () => {
  const base = 'D:\\Synology\\Projekte';
  const w = winFs([base, base + '\\Kunde', 'C:\\Windows', '\\\\boese\\x']);
  const opt = { path: path.win32, fs: w.fs };
  assert.equal(resolveRelativeFolder(base, 'Kunde', opt).path, base + '\\Kunde');
  assert.equal(resolveRelativeFolder(base, 'C:\\Windows', opt).code, 'outside');
  assert.equal(resolveRelativeFolder(base, 'C:Windows', opt).code, 'outside');
  assert.equal(resolveRelativeFolder(base, '..\\..\\Windows', opt).code, 'outside');
  assert.equal(resolveFolder(base, 'd:\\synology\\projekte\\kunde', opt).path, base + '\\Kunde');
  assert.equal(resolveFolder(base, '\\\\boese\\x', opt).ok, false);
  assert.ok(w.touched.every((p) => !p.startsWith('\\\\')), 'fremder Netzwerkpfad darf nicht angefasst werden');
});

test('Windows: Netzwerkfreigabe als Projektordner', () => {
  const base = '\\\\nas\\projekte';
  const w = winFs([base, base + '\\Kunde', '\\\\nas\\privat']);
  const opt = { path: path.win32, fs: w.fs };
  assert.equal(resolveFolder(base, '\\\\nas\\projekte\\Kunde', opt).path, base + '\\Kunde');
  assert.equal(resolveFolder(base, '\\\\nas\\privat', opt).ok, false);
});
