// Reihenfolge und Eindeutigkeit der Treffer zu einer Rufnummer.

// Wie pmp_normalize_phone() im Plugin: nur Ziffern, ohne Landes- und Orts-Null.
function normalizePhone(raw) {
  const text = String(raw || '').trim();
  let digits = text.replace(/\D/g, '');
  if (text.startsWith('+')) digits = digits.replace(/^49/, '');
  else if (digits.startsWith('00')) digits = digits.slice(2).replace(/^49/, '');
  return digits.replace(/^0+/, '');
}

// Der Server vergleicht notfalls nur die letzten 8 Ziffern; 0170 1234567 und
// 0160 1234567 kommen dann beide zurück. Exakte Treffer nach vorn sortieren und
// melden, wenn nicht klar ist, wer anruft.
function rankMatches(matches, number) {
  const wanted = normalizePhone(number);
  const exact = [];
  const rest = [];
  for (const m of matches || []) (wanted && normalizePhone(m.phone) === wanted ? exact : rest).push(m);
  const all = exact.concat(rest);
  return { matches: all, ambiguous: all.length > 1 && exact.length !== 1 };
}

module.exports = { normalizePhone, rankMatches };
