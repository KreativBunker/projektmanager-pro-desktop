// JSON-Konfigurationsdatei, die einen Absturz während des Schreibens übersteht:
// geschrieben wird in eine Zwischendatei, die dann umbenannt wird; die letzte
// gute Fassung bleibt als .bak liegen.

const nodeFs = require('fs');
const path = require('path');

function createConfigFile(filePath, defaults, fs = nodeFs) {
  const backupPath = filePath + '.bak';
  const tempPath = filePath + '.tmp';
  const brokenPath = filePath + '.defekt';
  let cache = null;
  let problem = ''; // '' | 'restored' | 'reset'

  function read(p) {
    const data = JSON.parse(fs.readFileSync(p, 'utf-8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Ungültiges Format');
    return data;
  }

  function loadStored() {
    // Fehlt die Datei, beginnt die Einrichtung bewusst von vorn (ohne .bak).
    if (!fs.existsSync(filePath)) return {};
    try { return read(filePath); } catch (err) {
      console.error('[config] Konfigurationsdatei beschädigt:', err.message);
    }
    try { fs.copyFileSync(filePath, brokenPath); } catch (_) {}
    try {
      const data = read(backupPath);
      problem = 'restored';
      return data;
    } catch (_) {
      problem = 'reset';
      return {};
    }
  }

  function stored() {
    if (!cache) cache = loadStored();
    return cache;
  }

  function load() {
    return { ...defaults, ...stored() };
  }

  function writeAtomic(target, text) {
    const fd = fs.openSync(tempPath, 'w', 0o600);
    try {
      fs.writeSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tempPath, target);
  }

  function save(data) {
    const merged = { ...load(), ...data };
    const text = JSON.stringify(merged, null, 2);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    writeAtomic(filePath, text);
    cache = merged;
    try { writeAtomic(backupPath, text); } catch (_) {}
    return { ...merged };
  }

  return {
    load,
    save,
    get: (key) => load()[key],
    set: (key, value) => save({ [key]: value }),
    // Meldet einmalig, ob beim Laden etwas repariert werden musste.
    takeProblem: () => { stored(); const p = problem; problem = ''; return p; },
  };
}

module.exports = { createConfigFile };
