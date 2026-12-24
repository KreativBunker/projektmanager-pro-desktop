// Auflösung von Projektordnern unterhalb des konfigurierten Synology-Ordners.
// Pfade kommen aus Links (pmp://…) bzw. von der Webseite und dürfen den
// Basisordner nie verlassen – auch nicht über "..", absolute Pfade,
// Netzwerkpfade (\\server\freigabe) oder symbolische Verknüpfungen.

const nodePath = require('path');
const nodeFs = require('fs');

// Ordner, die das Betriebssystem beim Öffnen startet statt anzeigt (macOS-Pakete).
const EXECUTABLE_BUNDLE = /\.(app|appex|bundle|command|kext|mpkg|pkg|plugin|prefpane|saver|scptd|workflow|action)$/i;

function isInside(base, target, path) {
  const rel = path.relative(base, target);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

function fail(code, message) {
  return { ok: false, code, message };
}

function realpath(fs, p) {
  return (fs.realpathSync.native || fs.realpathSync)(p);
}

// Prüft einen bereits absoluten Pfad. Der reine Textvergleich kommt zuerst,
// damit für fremde Netzwerkpfade gar kein Dateizugriff stattfindet.
function checkFolder(base, full, { path, fs }) {
  if (!isInside(base, full, path)) return fail('outside', 'Der Pfad liegt außerhalb des Projektordners.');
  let realBase, realFull;
  try { realBase = realpath(fs, base); } catch (_) {
    return fail('base-missing', 'Der Synology-Drive-Ordner ist nicht erreichbar.');
  }
  try { realFull = realpath(fs, full); } catch (_) {
    return fail('not-found', 'Ordner nicht gefunden.');
  }
  if (!isInside(realBase, realFull, path)) return fail('outside', 'Der Pfad liegt außerhalb des Projektordners.');
  let isDir = false;
  try { isDir = fs.statSync(realFull).isDirectory(); } catch (_) {}
  if (!isDir || EXECUTABLE_BUNDLE.test(realFull)) return fail('not-a-folder', 'Es können nur Ordner geöffnet werden.');
  return { ok: true, path: realFull };
}

function env(options) {
  return { path: (options && options.path) || nodePath, fs: (options && options.fs) || nodeFs };
}

function invalid(value) {
  return typeof value !== 'string' || value === '' || value.includes('\0');
}

// Pfad relativ zum Projektordner, z. B. "Kunde/Projekt".
function resolveRelativeFolder(base, relative, options) {
  const e = env(options);
  if (invalid(base)) return fail('no-base', 'Es ist kein Synology-Drive-Ordner eingestellt.');
  if (invalid(relative)) return fail('invalid', 'Der Pfad ist ungültig.');
  if (/^[\\/]{2}/.test(relative) || (e.path.sep === '\\' && /^[a-z]:/i.test(relative))) {
    return fail('outside', 'Der Pfad liegt außerhalb des Projektordners.');
  }
  // Ein einzelner führender Schrägstrich ist erlaubt: "/Kunde" = "Kunde".
  const root = e.path.resolve(base);
  return checkFolder(root, e.path.resolve(root, relative.replace(/^[\\/]/, '')), e);
}

// Vollständiger Pfad, wie ihn das Portal kennt. Liegt er nicht im
// Projektordner, werden schrittweise kürzere Endstücke darunter gesucht:
//   Portal:  /Users/Admin/SynologyDrive/ProjektManager/Kunde/Projekt
//   Ordner:  /Users/Lokal/SynologyDrive/ProjektManager
//   Treffer: /Users/Lokal/SynologyDrive/ProjektManager/Kunde/Projekt
function resolveFolder(base, original, options) {
  const e = env(options);
  if (invalid(base)) return fail('no-base', 'Es ist kein Synology-Drive-Ordner eingestellt.');
  if (invalid(original)) return fail('invalid', 'Der Pfad ist ungültig.');
  const root = e.path.resolve(base);
  if (e.path.isAbsolute(original)) {
    const direct = checkFolder(root, e.path.resolve(original), e);
    if (direct.ok || direct.code === 'base-missing') return direct;
  }
  const parts = original.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.includes('..')) return fail('outside', 'Der Pfad liegt außerhalb des Projektordners.');
  for (let i = 1; i < parts.length; i++) {
    const found = resolveRelativeFolder(base, parts.slice(i).join(e.path.sep), e);
    if (found.ok || found.code === 'base-missing') return found;
  }
  return fail('not-found', 'Ordner nicht gefunden.');
}

module.exports = { resolveRelativeFolder, resolveFolder };
