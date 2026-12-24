// Dateinamen und Öffnen-Regeln für Downloads.

const path = require('path');

// Nur diese Dateitypen werden nach dem Download automatisch geöffnet. Alles
// andere (Programme, Skripte, Verknüpfungen, HTML, Office-Dateien mit Makros,
// unbekannte Typen) wird nur im Ordner gezeigt.
const AUTO_OPEN = new Set([
  'pdf', 'txt', 'csv', 'rtf',
  'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp', 'pages', 'numbers', 'key',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'heic',
  'ai', 'eps', 'psd', 'indd', 'idml', 'cdr', 'dxf', 'dwg',
  'mp3', 'm4a', 'wav', 'mp4', 'mov', 'ics', 'vcf',
]);

function sanitizeFilename(name) {
  let n = String(name || '')
    .split(/[\\/]/).pop()
    // Steuer- und Schreibrichtungszeichen (täuschen eine andere Endung vor)
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/[. ]+$/, '')
    .trim();
  if (!n || n === '.' || n === '..') n = 'Download';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = '_' + n;
  return n;
}

// Freier Name im Ordner: "rechnung.pdf", sonst "rechnung (1).pdf" usw.
// isTaken(pfad) meldet vorhandene Dateien und gerade laufende Downloads.
function uniquePath(dir, name, isTaken) {
  const clean = sanitizeFilename(name);
  const ext = path.extname(clean);
  const stem = clean.slice(0, clean.length - ext.length);
  let candidate = path.join(dir, clean);
  for (let i = 1; isTaken(candidate); i++) candidate = path.join(dir, `${stem} (${i})${ext}`);
  return candidate;
}

function canAutoOpen(filePath) {
  const m = /\.([a-z0-9]+)$/i.exec(String(filePath || ''));
  return !!m && AUTO_OPEN.has(m[1].toLowerCase());
}

module.exports = { sanitizeFilename, uniquePath, canAutoOpen };
