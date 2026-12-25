// Darstellung der eigenen Fenster. Hell gilt, solange das Portal nichts anderes meldet.

// Fensterhintergrund bis zum ersten Bild und Farben für Seiten ohne Stylesheet,
// Werte aus assets/pmp-tokens.css (Test in tests/theme.test.js).
const COLORS = {
  light: { background: '#f3f5f8', text: '#17212d', muted: '#526070', track: '#dde3ea' },
  dark: { background: '#12171d', text: '#e7ebf0', muted: '#a7b3c0', track: '#323d4a' },
};

const isTheme = (value) => value === 'light' || value === 'dark';
const normalizeTheme = (value) => (isTheme(value) ? value : 'light');

module.exports = { COLORS, isTheme, normalizeTheme };
