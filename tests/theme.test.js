const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { COLORS, isTheme, normalizeTheme } = require('../lib/theme');
const { pickSettings } = require('../lib/settings');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf-8');
const css = read('assets/pmp-tokens.css');
const blocks = { light: css.slice(0, css.indexOf('@media screen')), dark: css.slice(css.indexOf('@media screen')) };

function token(theme, name) {
  const m = blocks[theme].match(new RegExp(`--pmp-${name}:\\s*([^;]+);`));
  assert.ok(m, `${name} fehlt in ${theme}`);
  return m[1].replace(/^var\([^,]+,\s*(#\w+)\)$/, '$1');
}

function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('nur light und dark sind gültig, alles andere gilt als hell', () => {
  assert.ok(isTheme('light') && isTheme('dark'));
  for (const wert of [undefined, null, '', 'system', 'DARK', {}, 'toString']) {
    assert.equal(isTheme(wert), false);
    assert.equal(normalizeTheme(wert), 'light');
  }
  assert.equal(normalizeTheme('dark'), 'dark');
});

test('Einstellungsfenster können die Darstellung nicht setzen', () => {
  assert.deepEqual(pickSettings({ theme: 'dark' }), {});
});

// Dieselbe Datei wie assets/css/pmp-tokens.css im ProjektManager. Ändert sie
// sich dort, hier kopieren und die Prüfsumme anpassen.
test('Farbliste ist die des Portals', () => {
  assert.equal(crypto.createHash('sha256').update(css).digest('hex'), '7174eed95919b82367c961071a1d2fc8a5b48fd956ea2a2ca293ab43301ad5a0');
});

test('Fensterfarben stimmen mit der Farbliste überein', () => {
  for (const theme of ['light', 'dark']) {
    assert.equal(COLORS[theme].background, token(theme, 'app-bg'));
    assert.equal(COLORS[theme].text, token(theme, 'text-color'));
    assert.equal(COLORS[theme].muted, token(theme, 'text-muted'));
    assert.equal(COLORS[theme].track, token(theme, 'border-color'));
  }
});

test('Schrift der Fenster ist in Hell und Dunkel lesbar', () => {
  const pairs = [
    ['text-muted', 'surface-sunken'], ['text-muted', 'surface-alt'], ['text-muted', 'surface-raised'],
    ['success-text', 'surface-sunken'], ['warning-text', 'surface-sunken'], ['danger-text', 'surface-sunken'],
    ['danger-text', 'surface-raised'], ['warning-text', 'surface-raised'],
    ['danger-text', 'danger-soft'], ['warning-text', 'warning-soft'], ['success-text', 'success-soft'],
    ['link', 'info-soft'], ['link', 'surface-alt'], ['button-text-color', 'primary-color'], ['text-color', 'app-bg'],
  ];
  for (const theme of ['light', 'dark']) {
    for (const [fg, bg] of pairs) {
      const value = contrast(token(theme, fg), token(theme, bg));
      assert.ok(value >= 4.5, `${theme}: ${fg} auf ${bg} nur ${value.toFixed(2)}`);
    }
  }
});

test('eigene Fenster haben keine festen Farben mehr', () => {
  for (const file of ['shell.html', 'config.html', 'setup.html', 'caller-popup.html']) {
    const html = read(file);
    const styles = [html.match(/<style>([\s\S]*?)<\/style>/)[1], ...[...html.matchAll(/style="([^"]*)"/g)].map((m) => m[1])].join('\n');
    assert.deepEqual(styles.match(/#[0-9a-f]{3,8}\b/gi) || [], [], file);
    assert.ok(html.indexOf('theme-page.js') > 0 && html.indexOf('theme-page.js') < html.indexOf('<style>'), file);
  }
});
