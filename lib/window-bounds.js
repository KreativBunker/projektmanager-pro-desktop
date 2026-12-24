// Gespeicherte Fensterposition mit den vorhandenen Bildschirmen abgleichen.

const DEFAULT = { width: 1280, height: 800 };
const MIN_VISIBLE = 100; // so viel muss (Breite und oberer Rand) sichtbar sein

function num(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

// workAreas: [{ x, y, width, height }] aller Bildschirme. Liefert die
// gespeicherten Werte oder – falls das Fenster dort nicht erreichbar wäre –
// nur die Größe; Electron zentriert dann auf dem Hauptbildschirm.
function visibleBounds(saved, workAreas) {
  const b = saved || {};
  const width = num(b.width) && b.width >= 200 ? Math.round(b.width) : DEFAULT.width;
  const height = num(b.height) && b.height >= 200 ? Math.round(b.height) : DEFAULT.height;
  if (!num(b.x) || !num(b.y)) return { width, height };
  const x = Math.round(b.x);
  const y = Math.round(b.y);
  const reachable = (workAreas || []).some((a) => {
    const overlapX = Math.min(x + width, a.x + a.width) - Math.max(x, a.x);
    // Die Titelleiste muss greifbar sein, daher zählt die obere Kante.
    return overlapX >= MIN_VISIBLE && y >= a.y - 20 && y <= a.y + a.height - MIN_VISIBLE;
  });
  return reachable ? { x, y, width, height } : { width, height };
}

module.exports = { visibleBounds };
