// Alles, was die App zur Laufzeit lädt, muss im Installationspaket landen
// ("files" in electron-builder.config.js) – sonst startet nur die gebaute App nicht.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const patterns = require('../electron-builder.config.js').files;
const packed = (file) => patterns.some((p) => (p.endsWith('/**/*') ? file.startsWith(p.slice(0, -4)) : p === file));

test('alle geladenen Dateien sind im Paket enthalten', () => {
  const seen = new Set();
  const queue = ['main.js'];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    assert.ok(fs.existsSync(path.join(root, file)), file + ' fehlt');
    assert.ok(packed(file), file + ' fehlt in "files"');
    if (!/\.(js|html)$/.test(file)) continue;
    const text = fs.readFileSync(path.join(root, file), 'utf-8');
    const dir = path.posix.dirname(file);
    for (const m of text.matchAll(/require\('(\.[^']+)'\)/g)) {
      const target = path.posix.join(dir, m[1]);
      queue.push(target.endsWith('.js') ? target : target + '.js');
    }
    for (const m of text.matchAll(/__dirname, '([\w-]+\.(?:js|html))'/g)) queue.push(m[1]);
    for (const m of text.matchAll(/<script src="([^"]+)"/g)) queue.push(m[1]);
    for (const m of text.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) queue.push(m[1]);
    for (const m of text.matchAll(/new Audio\('([^']+)'/g)) queue.push(m[1]);
  }
  for (const file of ['site-view.js', 'preload.js', 'settings-preload.js', 'lib/call-queue.js', 'caller-popup.html', 'theme-page.js', 'assets/pmp-tokens.css']) assert.ok(seen.has(file), file);
});
