const test = require('node:test');
const assert = require('node:assert/strict');
const CallQueue = require('../lib/call-queue');
const { normalizePhone, rankMatches } = require('../lib/phone');

const note = (text) => ({ fields: { noteInput: text } });

test('B097: begonnene Notiz bleibt bei einem zweiten Anruf erhalten', () => {
  const q = CallQueue.create();
  assert.equal(q.add({ callKey: 1 }), true);
  q.patch(1, { draft: note('500 Flyer bis Freitag') });
  assert.equal(q.add({ callKey: 2 }), false);
  assert.equal(q.active().callKey, 1);
  assert.equal(q.active().draft.fields.noteInput, '500 Flyer bis Freitag');
  assert.deepEqual(q.list().map((c) => c.callKey), [1, 2]);
  assert.equal(q.remove(1).callKey, 2);
});

test('angenommener Anruf bleibt vorn, unberührter wird ersetzt', () => {
  const q = CallQueue.create();
  q.add({ callKey: 1 });
  assert.equal(q.add({ callKey: 2 }), true);
  assert.deepEqual(q.list().map((c) => c.callKey), [2]);
  q.patch(2, { answered: true });
  assert.equal(q.add({ callKey: 3 }), false);
  assert.equal(q.active().callKey, 2);
});

test('Schließen behält nur ungespeicherte Notizen; neuer Anruf steht dann vorn', () => {
  const q = CallQueue.create();
  q.add({ callKey: 1 });
  q.patch(1, { draft: note('offen') });
  q.add({ callKey: 2 });
  assert.equal(q.close(), 1);
  assert.equal(q.active(), null);
  assert.equal(q.add({ callKey: 3 }), true);
  assert.deepEqual(q.list().map((c) => c.callKey), [1, 3]);
  q.patch(1, { saved: true });
  assert.equal(q.close(), 0);
});

test('viele Anrufe verdrängen nie eine Notiz', () => {
  const q = CallQueue.create();
  q.add({ callKey: 1 });
  q.patch(1, { draft: note('wichtig') });
  for (let i = 2; i < 30; i++) q.add({ callKey: i });
  assert.equal(q.list().length, 8);
  assert.equal(q.active().draft.fields.noteInput, 'wichtig');
  assert.equal(q.list().at(-1).callKey, 29);
});

test('B343: exakte Nummer vor ähnlicher Nummer', () => {
  assert.equal(normalizePhone('+49 160 1234567'), normalizePhone('0160/1234567'));
  assert.equal(normalizePhone('0049 (0)30 12345'), '3012345');
  const wrong = { customer_id: 1, phone: '0170 1234567' };
  const right = { customer_id: 2, phone: '0160 1234567' };
  assert.deepEqual(rankMatches([wrong, right], '+49 160 1234567'), { matches: [right, wrong], ambiguous: false });
  assert.equal(rankMatches([wrong, { customer_id: 3, phone: '0151 1234567' }], '01601234567').ambiguous, true);
  assert.equal(rankMatches([wrong], '01601234567').ambiguous, false);
  assert.deepEqual(rankMatches(undefined, ''), { matches: [], ambiguous: false });
});
