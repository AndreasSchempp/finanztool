import test from 'node:test'; import assert from 'node:assert/strict';
import * as M from '../docs/js/model.js'; import * as C from '../docs/js/crypto.js'; import { demoState } from '../docs/js/demo.js';
const pos = (id, type, values, extra) => ({ id, type, name: id, liquid: false, linkedTo: null, category: '', note: '', values: values.map(([date, cents]) => ({ date, cents })), ...extra });

test('deutsche Beträge', () => {
  for (const [t, c] of [['1.234,56', 123456], ['1.234', 123400], ['1234.5', 123450], ['1234,5 €', 123450], ['0', 0], ['350.000', 35000000], ['0,07', 7], ['1.29', 129]]) assert.equal(M.parseAmount(t), c, t);
  for (const t of ['', '-5', 'abc', '1,234.56', '1.23.4', '1e5', '1,234', '12.3456']) assert.equal(M.parseAmount(t), null, t);
  assert.equal(M.parseAmount(M.amountInput(123456789)), 123456789);
});
test('Prozentwerte', () => {
  for (const [t, v] of [['1,25', 1250], ['0.1', 100], ['2,35 %', 2350], ['', undefined], ['abc', null], ['-1', null], ['100', null]]) assert.equal(M.parsePercent(t), v, t);
  assert.equal(M.fmtPercent(1250), '1,25');
});
test('Einzelwerte: Summe, Zusammenfassung, Prüfung', () => {
  for (const [t, v] of [['12,5', 12500000], ['1.234', 1234000000], ['0,000001', 1], ['', undefined], ['1.5', null], ['-1', null]]) assert.equal(M.parseShares(t), v, t);
  const x = (id, code, values) => ({ id, name: id, kind: 'etf', code, values: values.map(([date, cents]) => ({ date, cents })) });
  const p = pos('d', 'etf', [['2024-01-01', 500], ['2024-06-01', 999]], { holdings: [x('a', 'AAAAAA', [['2024-03-01', 100], ['2024-06-01', 200]]), x('b', '', [['2024-04-01', 50]])] });
  M.deriveDepot(p);
  assert.deepEqual(p.values.map((v) => [v.date, v.cents]), [['2024-01-01', 500], ['2024-03-01', 100], ['2024-04-01', 150], ['2024-06-01', 250]]);
  const q = pos('e', 'etf', [['2024-06-01', 30]], { holdings: [x('anders', 'AAAAAA', [['2024-06-01', 30]])] });
  const s = { ...M.emptyState(), positions: [p, q] }; M.validate(s);
  const all = M.allHoldings(s, '2024-07-01'); assert.deepEqual(all.map((y) => [y.cents, y.parts.length]), [[230, 2], [50, 1]]);
  assert.equal(all.reduce((t, y) => t + y.cents, 0), M.totals(s, '2024-07-01').assets);
  assert.match(M.toCsv(s), /"Einzelwert";"d";"ETFs";"a \(AAAAAA\)"/);
  p.type = 'konto'; assert.throws(() => M.validate(s));
});
test('Nettovermögen, verfügbar, Schulden', () => {
  const s = { ...M.emptyState(), positions: [pos('w', 'wohnung', [['2024-01-01', 100], ['2025-01-01', 150]]), pos('e', 'etf', [['2024-06-01', 40]], { liquid: true }), pos('k', 'kredit', [['2024-01-01', 80]], { linkedTo: 'w' })] };
  assert.deepEqual(M.totals(s, '2024-12-31'), { assets: 140, debts: 80, liquid: 40, net: 60 });
  assert.equal(M.totals(s, '2025-01-01').net, 110);
  assert.equal(M.yearChange(s, '2025-03-01'), null, 'ETF fehlte vor einem Jahr');
  assert.equal(M.yearChange(s, '2025-06-01'), 50);
  assert.equal(M.linkedDebts(s, 'w', '2025-01-01'), 80);
  assert.deepEqual(M.series(s, '2024-03-15').map((p) => p.date), ['2024-01-31', '2024-02-29', '2024-03-15']);
  assert.equal(M.yearBefore('2024-02-29'), '2023-02-28');
});
test('Zahlungen je Monat, Löschen räumt Verweise auf', () => {
  const s = demoState(new Date(2026, 11, 24)); M.validate(s);
  assert.equal(M.flowRest(s.flows), (3400 - 900 - 290 - 32 - 150 - 20 - 1050 - 400 - 250) * 100);
  const g = s.flows.filter((f) => f.kind === 'zufluss');
  assert.equal(M.yearly(g, '2026-12-24'), 30000); assert.equal(M.yearly(g, '2027-10-15'), 0); assert.equal(M.yearly(g, '2026-10-14'), 0);
  assert.equal(M.yearly(s.flows.filter((f) => f.kind === 'bonus')), 250000);
  assert.match(M.toCsv(s), /"Einkommen";"";"";"Gehalt";"monatlich";3400,00/);
  M.removePosition(s, 'demo-wohnung'); M.validate(s);
  assert.equal(s.positions.find((p) => p.type === 'kredit').linkedTo, null);
  assert.equal(s.flows.length, 9);
});
test('Prüfung lehnt defekte Daten ab', () => {
  for (const f of [(s) => (s.schema = 2), (s) => (s.positions[0].values[0].cents = 1.5), (s) => (s.positions[0].type = 'constructor'), (s) => (s.flows[0].positionId = 'x'), (s) => s.positions[1].values.reverse(), (s) => (s.flows.find((f) => f.kind === 'kosten').months = 0)]) { const s = demoState(); f(s); assert.throws(() => M.validate(s)); }
});
test('CSV entschärft Formeln', () => {
  const s = demoState(); s.positions[0].name = '=HYPERLINK("x")';
  assert.match(M.toCsv(s), /"'=HYPERLINK\(""x""\)"/);
});
test('Verschlüsselung: Rundlauf, falsches Passwort, Manipulation', async () => {
  const s = await C.newSession('Fünf zufällige Wörter'), e = await C.seal(s, { a: 'Geheim ä€' }), e2 = await C.seal(s, { a: 1 });
  assert.notEqual(e.iv, e2.iv); assert.ok(!JSON.stringify(e).includes('Geheim'));
  assert.deepEqual((await C.open('Fünf zufällige Wörter'.normalize('NFD'), e)).data, { a: 'Geheim ä€' });
  const geheim = crypto.getRandomValues(new Uint8Array(32)), w = await C.wrapKey('Fünf zufällige Wörter', e, geheim);
  assert.deepEqual((await C.openWithSecret(w, e, geheim)).data, { a: 'Geheim ä€' });
  await assert.rejects(C.openWithSecret(w, e, new Uint8Array(32)), /passt nicht/);
  await assert.rejects(C.wrapKey('falsch', e, geheim), C.WrongPassword);
  await assert.rejects(C.open('falsch', e), C.WrongPassword);
  await assert.rejects(C.open('Fünf zufällige Wörter', { ...e, ct: (e.ct[0] === 'A' ? 'B' : 'A') + e.ct.slice(1) }), C.WrongPassword);
  await assert.rejects(C.open('Fünf zufällige Wörter', { ...e, iter: 1000 }), /keine gültige/);
});
