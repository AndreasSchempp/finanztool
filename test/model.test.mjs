import test from 'node:test'; import assert from 'node:assert/strict';
import * as M from '../docs/js/model.js'; import * as C from '../docs/js/crypto.js'; import * as P from '../docs/js/plan.js'; import { demoState } from '../docs/js/demo.js';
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
const kredit = (values, loan) => pos('k', 'kredit', values, { loan: { rate: 2400, payment: 1000_00, fixedUntil: '2030-12-31', ...loan } });
test('Datum: Monatsenden', () => {
  assert.equal(M.nextMonthEnd('2024-02-10'), '2024-02-29'); assert.equal(M.nextMonthEnd('2024-12-31'), '2025-01-31'); assert.equal(M.addMonths('2024-08-31', 6), '2025-02-28'); assert.equal(M.addMonths('2020-03-15', 126), '2030-09-15');
});
test('Kredit: Fortschreibung stimmt mit der Formel überein', () => {
  const p = kredit([['2025-12-31', 200000_00]]), i = 0.024 / 12, f = (n) => 200000 * (1 + i) ** n - 1000 * (((1 + i) ** n - 1) / i);
  assert.equal(M.valueAt(p, '2026-01-30'), 200000_00); assert.equal(M.valueAt(p, '2026-01-31'), 199400_00);
  for (const [d, n] of [['2026-12-31', 12], ['2030-12-31', 60]]) assert.ok(Math.abs(M.valueAt(p, d) / 100 - f(n)) < 0.5, d);
  const o = P.loanOutlook(p, '2026-01-15'); assert.ok(Math.abs(o.atEnd / 100 - f(60)) < 0.5);
  const sum = (k) => o.years.reduce((s, y) => s + y[k], 0); assert.equal(sum('repaid'), o.start - o.atEnd); assert.equal(sum('interest'), o.interest); assert.equal(sum('interest') + sum('repaid'), 60 * 1000_00);
  const n = Math.ceil(-Math.log(1 - (200000 * i) / 1000) / Math.log(1 + i)); assert.equal(o.free, M.monthEnd(M.addMonths('2025-12-31', n)));
  const e = P.loanOutlook(p, '2026-01-15', 5000_00); assert.equal(e.paidExtra, 25000_00); assert.ok(e.interest < o.interest && e.atEnd < o.atEnd - 25000_00 && e.free < o.free);
  assert.match(P.loanOutlook(kredit([['2025-12-31', 200000_00]], { payment: 300_00 }), '2026-01-15').error, /Zinsen/); assert.equal(M.valueAt(kredit([['2025-12-31', 200000_00]], { payment: 300_00 }), '2027-01-01'), 200000_00);
  assert.equal(P.loanOutlook(kredit([['2025-12-31', 2000_00]]), '2026-01-01').atEnd, 0, 'vor Ende abbezahlt');
  assert.equal(P.loanOutlook(p, '2031-01-15').atEnd, M.valueAt(p, '2031-01-15'), 'Zinsbindung vorbei');
  assert.equal(P.earliestExit({ disbursed: '2020-03-15' }), '2030-09-15');
  assert.ok(Math.abs(P.annuity(100000_00, 3000, 120) / 100 - 965.61) < 0.02); assert.equal(P.annuity(1200_00, 0, 12), 100_00);
});
test('Bausparer: Guthaben, Zuteilung, Deckung', () => {
  const b = (bau) => pos('b', 'bausparer', [['2025-12-31', 10000_00]], { bau: { tarif: '', gruppe: '', summe: 40000_00, guthabenzins: 0, saving: 500_00, ...bau } });
  assert.equal(M.valueAt(b(), '2026-12-31'), 16000_00); assert.equal(M.valueAt(b({ saving: 0 }), '2026-12-31'), 10000_00); assert.equal(M.valueAt(b(), '2040-12-31'), 40000_00, 'nicht über die Bausparsumme');
  const t = '2026-01-15';
  assert.equal(P.allotment(b({ zuteilung: '2028-03-01' }), t).date, '2028-03-01');
  assert.deepEqual(P.allotment(b(), t), { date: null, source: 'schätzung', missing: ['Mindestguthaben', 'Bewertungszahl'] });
  const voll = { minPct: 40000, bz: 4e6, bzPrev: 3e6, bzGoal: 6e6, bzDate: '2025-12-31' };
  assert.equal(P.allotment(b(voll), t).date, '2027-12-31', 'Bewertungszahl bremst'); assert.equal(P.allotment(b({ ...voll, bz: 7e6 }), t).date, '2026-12-31', 'Mindestguthaben bremst');
  assert.match(P.allotment(b({ ...voll, saving: 0 }), t).reason, /nicht erreicht/); assert.ok(P.allotment(b({ minPct: 40000 }), t).missing.includes('Bewertungszahl'));
  const k = P.contribution(b({ ...voll, loanPayment: 200_00 }), '2028-12-31', t); assert.deepEqual([k.saved, k.loan, k.ready], [28000_00, 12000_00, true]);
  const spaet = P.contribution(b(voll), '2026-12-31', t); assert.deepEqual([spaet.saved, spaet.loan, spaet.ready], [16000_00, 0, false]);
  assert.deepEqual(P.coverage(50000_00, [k, spaet]), { saved: 44000_00, loans: 12000_00, usedSaved: 44000_00, usedLoan: 6000_00, open: 0, payment: 200_00 });
  assert.equal(P.coverage(100000_00, [P.contribution(b(voll), '2028-12-31', t)]).payment, null);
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
  assert.equal(M.flowRest(s.flows), (3400 - 900 - 290 - 32 - 150 - 20 - 1050 - 400 - 250 - 100) * 100);
  const g = s.flows.filter((f) => f.kind === 'zufluss');
  assert.equal(M.yearly(g, '2026-12-24'), 30000); assert.equal(M.yearly(g, '2027-10-15'), 0); assert.equal(M.yearly(g, '2026-10-14'), 0);
  assert.equal(M.yearly(s.flows.filter((f) => f.kind === 'bonus')), 250000);
  assert.match(M.toCsv(s), /"Einkommen";"";"";"Gehalt";"monatlich";3400,00/);
  M.removePosition(s, 'demo-wohnung'); M.validate(s);
  assert.equal(s.positions.find((p) => p.type === 'kredit').linkedTo, null);
  assert.equal(s.flows.length, 10);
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
