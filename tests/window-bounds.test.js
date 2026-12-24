const test = require('node:test');
const assert = require('node:assert/strict');
const { visibleBounds } = require('../lib/window-bounds');

const main = { x: 0, y: 0, width: 1920, height: 1040 };
const left = { x: -1920, y: 0, width: 1920, height: 1080 };

test('B346: Position auf fehlendem Bildschirm wird verworfen, Größe bleibt', () => {
  assert.deepEqual(visibleBounds({ x: 5000, y: 4000, width: 900, height: 700 }, [main]), { width: 900, height: 700 });
  assert.deepEqual(visibleBounds({ x: -1500, y: 100, width: 900, height: 700 }, [main]), { width: 900, height: 700 });
  assert.deepEqual(visibleBounds({ x: 100, y: -500, width: 900, height: 700 }, [main]), { width: 900, height: 700 });
});

test('gültige Position bleibt, auch auf dem Zweitbildschirm', () => {
  const b = { x: -1500, y: 100, width: 900, height: 700 };
  assert.deepEqual(visibleBounds(b, [main, left]), b);
});

test('fehlende oder kaputte Werte', () => {
  assert.deepEqual(visibleBounds(undefined, [main]), { width: 1280, height: 800 });
  assert.deepEqual(visibleBounds({ x: 'a', y: null, width: 5, height: NaN }, [main]), { width: 1280, height: 800 });
});
