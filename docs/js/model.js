// Reines Rechenmodell: kein DOM, kein Speicher, kein Netz. Beträge immer in ganzen Cent.
export const SCHEMA = 1;

export const TYPES = {
  wohnung:   { label: 'Immobilie', side: 'asset', liquid: false },
  stellplatz:{ label: 'Stellplatz / Wohnwagen', side: 'asset', liquid: false },
  etf:       { label: 'ETF / Depot', side: 'asset', liquid: true },
  bausparer: { label: 'Bausparer', side: 'asset', liquid: false },
  konto:     { label: 'Konto / Tagesgeld', side: 'asset', liquid: true },
  sonstiges: { label: 'Sonstiger Wert', side: 'asset', liquid: false },
  kredit:    { label: 'Kredit', side: 'debt', liquid: false },
  schuld:    { label: 'Sonstige Schuld', side: 'debt', liquid: false },
};
export const KINDS = { einkommen: 'Einkommen', bonus: 'Bonus und Sonderzahlungen', zufluss: 'Geschenke und Sonstiges', kosten: 'Laufende Kosten', rate: 'Kreditraten', sparen: 'Sparen' };
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** Unregelmäßige Einnahmen: eigene Jahressumme, zählen nicht zum monatlichen Rest. */
export const EXTRA = ['bonus', 'zufluss'];
export const INTERVALS = { 0: 'einmalig', 1: 'monatlich', 3: 'vierteljährlich', 6: 'halbjährlich', 12: 'jährlich' };

/** Eigene Kategorie schlägt die Standardbezeichnung. */
export const labelOf = (p) => p.category || TYPES[p.type].label;
export const THEMES = { system: 'Wie das Gerät', light: 'Hell', dark: 'Dunkel' };
export const LOCK_MINUTES = { 1: '1 Minute', 5: '5 Minuten', 15: '15 Minuten' };
export const sideOf = (p) => TYPES[p.type].side;
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
export const emptyState = () => ({ schema: SCHEMA, positions: [], flows: [], sample: false, lastBackup: null, changed: false, settings: { theme: 'system', lock: 5, hide: false } });

// ---- Datum (immer lokales Datum als JJJJ-MM-TT) ----
const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return y >= 1900 && iso(new Date(y, m - 1, d)) === s;
}
export function yearBefore(s) {
  const [y, m, d] = s.split('-').map(Number);
  return m === 2 && d === 29 ? `${y - 1}-02-28` : `${y - 1}-${pad(m)}-${pad(d)}`;
}
export const positive = (n) => typeof n === 'number' && n > 0;
export const monthEnd = (s) => iso(new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)), 0));
/** Nächster Monatsletzter nach dem Datum. Zu diesem Termin rechnet das Modell Raten und Zinsen. */
export const nextMonthEnd = (s) => (monthEnd(s) > s ? monthEnd(s) : iso(new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) + 1, 0)));
export function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number), last = new Date(y, m + n, 0);
  return iso(new Date(last.getFullYear(), last.getMonth(), Math.min(d, last.getDate())));
}
const monthEndsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + (monthEnd(b) === b) - (monthEnd(a) === a);
export const fmtDate = (s) => s.split('-').reverse().join('.');

// ---- Beträge ----
export function parseAmount(text) {
  let s = String(text).replace(/[\s\u00a0€]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, '');
  else if (!/^\d+([.,]\d{1,2})?$/.test(s)) return null;
  const [e, c = ''] = s.replace(',', '.').split('.');
  const cents = Number(e) * 100 + Number(c.padEnd(2, '0'));
  return cents <= 1e13 ? cents : null;
}
const nf0 = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
export const eur = (c) => nf0.format(Math.round(c / 100) || 0);
export const eur2 = (c) => nf2.format(c / 100);
export const amountInput = (c) => (c / 100).toLocaleString('de-DE', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });

/** Prozent mit bis zu drei Nachkommastellen als ganze Tausendstel, z. B. „1,25“ -> 1250. Leer -> undefined, ungültig -> null. */
export function parsePercent(text) {
  const s = String(text).replace(/[\s\u00a0%]/g, '').replace(',', '.');
  if (!s) return undefined;
  if (!/^\d{1,2}(\.\d{1,3})?$/.test(s)) return null;
  return Math.round(Number(s) * 1000);
}
export const fmtPercent = (m) => (m / 1000).toLocaleString('de-DE', { maximumFractionDigits: 3 });

/** Stückzahl als Millionstel, z. B. „12,5“ -> 12500000. Punkte sind Tausenderpunkte. Leer -> undefined, ungültig -> null. */
export function parseShares(text) {
  let s = String(text).replace(/[\s\u00a0]/g, '');
  if (!s) return undefined;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d{1,8}(,\d{1,6})?$/.test(s)) return null;
  const [a, b = ''] = s.split(',');
  return Number(a) * 1e6 + Number(b.padEnd(6, '0'));
}
export const fmtShares = (n) => (n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 6 });

// ---- Einzelwerte im Depot ----
export const HOLDING_KINDS = { etf: 'ETFs', aktie: 'Aktien', sonst: 'Sonstiges', bar: 'Guthaben im Depot' };
/** Ab dem ersten Einzelwert ist der Depotwert immer die Summe der Einzelwerte. Ältere Depotwerte bleiben stehen. */
export function deriveDepot(p) {
  const dates = [...new Set((p.holdings ?? []).flatMap((x) => x.values.map((v) => v.date)))].sort();
  if (!dates.length) return;
  p.values = [...p.values.filter((v) => v.date < dates[0]), ...dates.map((date) => ({ date, cents: p.holdings.reduce((s, x) => s + (valueAt(x, date) ?? 0), 0) }))];
}
/** Alle Einzelwerte über alle Depots. Gleiche ISIN/WKN (sonst gleicher Name) wird zusammengefasst. */
export function allHoldings(state, date) {
  const map = new Map();
  for (const p of state.positions) for (const x of p.holdings ?? []) {
    const cents = valueAt(x, date) ?? 0;
    if (!cents) continue;
    const key = x.code || x.kind + ':' + x.name.toLowerCase();
    const e = map.get(key) ?? { name: x.name, kind: x.kind, cents: 0, parts: [] };
    e.cents += cents; e.parts.push({ depot: p.name, id: p.id, cents });
    map.set(key, e);
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents);
}

// ---- Auswertung ----
export const loanMonth = (cents, rate) => Math.round((cents * rate) / 1_200_000); // Zinsen eines Monats
/** Wird der Stand zwischen den Eingaben automatisch weitergerechnet? */
export const isProjected = (p) => (p.type === 'kredit' ? !!p.loan && positive(p.loan.payment) : p.type === 'bausparer' && !!p.bau && positive(p.bau.saving));
/** Wert am Stichtag, sonst null. Kredit und Bausparer werden ab der letzten Eingabe monatlich fortgeschrieben. */
export function valueAt(p, date) {
  let last = null;
  for (const x of p.values) { if (x.date > date) break; last = x; }
  if (!last) return null;
  if (!isProjected(p)) return last.cents;
  let v = last.cents, n = Math.min(1200, monthEndsBetween(last.date, date));
  if (p.loan) { if (p.loan.payment > loanMonth(v, p.loan.rate)) while (n-- > 0 && v > 0) v = Math.max(0, v + loanMonth(v, p.loan.rate) - p.loan.payment); }
  else while (n-- > 0) v += loanMonth(v, p.bau.guthabenzins ?? 0) + (p.bau.summe && v >= p.bau.summe ? 0 : p.bau.saving);
  return v;
}
/** Raten stehen nur unter „Zahlungen“. Hier werden sie in Kredit und Bausparer gespiegelt, damit es eine einzige Quelle gibt. */
export function syncPlans(state) {
  const sum = (p, kind) => flowSum(state.flows.filter((f) => f.positionId === p.id && f.kind === kind));
  for (const p of state.positions) {
    if (p.loan) p.loan.payment = sum(p, 'rate');
    if (p.bau) p.bau.saving = sum(p, 'sparen');
  }
  return state;
}
export function totals(state, date) {
  const t = { assets: 0, debts: 0, liquid: 0 };
  for (const p of state.positions) {
    const v = valueAt(p, date) ?? 0;
    if (sideOf(p) === 'debt') t.debts += v;
    else { t.assets += v; if (p.liquid) t.liquid += v; }
  }
  t.net = t.assets - t.debts;
  return t;
}
/** Veränderung zum Vorjahr – nur wenn alle Positionen schon damals erfasst waren, sonst wäre sie irreführend. */
export function yearChange(state, date) {
  const before = yearBefore(date);
  const used = state.positions.filter((p) => valueAt(p, date) !== null);
  if (!used.length || used.some((p) => valueAt(p, before) === null)) return null;
  return totals(state, date).net - totals(state, before).net;
}
/** Monatsendwerte vom ersten Eintrag bis heute; letzter Punkt ist der heutige Stand. */
export function series(state, date) {
  const first = state.positions.flatMap((p) => p.values.map((v) => v.date)).filter((d) => d <= date).sort()[0];
  if (!first) return [];
  let [y, m] = first.split('-').map(Number);
  const out = [];
  for (;;) {
    const end = iso(new Date(y, m, 0));
    if (end >= date) break;
    out.push({ date: end, ...totals(state, end) });
    if (++m > 12) { m = 1; y++; }
  }
  out.push({ date, ...totals(state, date) });
  return out;
}
export function linkedDebts(state, id, date) {
  return state.positions.filter((p) => p.linkedTo === id && sideOf(p) === 'debt').reduce((s, p) => s + (valueAt(p, date) ?? 0), 0);
}
export const monthly = (f) => f.cents / f.months;
/** Regelmäßiges Einkommen minus Ausgaben und Sparen, pro Monat. Boni und Geschenke zählen bewusst nicht mit: Sie sind unsicher und kommen nicht jeden Monat. */
export const flowRest = (flows) => flowSum(flows.filter((f) => f.kind === 'einkommen')) - flowSum(flows.filter((f) => f.kind !== 'einkommen' && !EXTRA.includes(f.kind)));
/** Jahressumme. Einmaliges zählt ab seinem Datum zwölf Monate lang mit. */
export const yearly = (flows, date = today()) => Math.round(flows.reduce((s, f) => s + (f.months ? (f.cents * 12) / f.months : f.date > yearBefore(date) && f.date <= date ? f.cents : 0), 0));
export const flowSum = (flows) => Math.round(flows.reduce((s, f) => s + monthly(f), 0));

// ---- Änderungen (arbeiten auf einer Kopie, die der Aufrufer bereitstellt) ----
export function setValue(p, date, cents) {
  p.values = [...p.values.filter((v) => v.date !== date), { date, cents }].sort((a, b) => (a.date < b.date ? -1 : 1));
}
export function removePosition(state, id) {
  state.positions = state.positions.filter((p) => p.id !== id);
  state.flows = state.flows.filter((f) => f.positionId !== id);
  for (const p of state.positions) if (p.linkedTo === id) p.linkedTo = null;
}

/** Prüft geladene Daten streng, damit ein defektes Backup nie halb übernommen wird. */
export function validate(s) {
  const ok = (c, msg) => { if (!c) throw new Error('Datenformat ungültig: ' + msg); };
  const cents = (c) => Number.isSafeInteger(c) && c >= 0;
  ok(s && typeof s === 'object', 'kein Datensatz');
  if (s.schema > SCHEMA) throw new Error('Diese Daten stammen aus einer neueren App-Version.');
  ok(s.schema === SCHEMA, 'Version');
  ok(Array.isArray(s.positions) && Array.isArray(s.flows), 'Listen');
  const ids = new Set();
  for (const p of s.positions) {
    ok(p && typeof p.id === 'string' && !ids.has(p.id), 'Position'); ids.add(p.id);
    ok(Object.hasOwn(TYPES, p.type) && typeof p.name === 'string' && typeof p.liquid === 'boolean' && typeof p.category === 'string' && typeof p.note === 'string', 'Position');
    if (p.holdings !== undefined) {
      ok(p.type === 'etf' && Array.isArray(p.holdings) && p.holdings.length > 0, 'Einzelwerte');
      const seen = new Set();
      for (const x of p.holdings) {
        ok(x && typeof x.id === 'string' && !seen.has(x.id) && typeof x.name === 'string' && Object.hasOwn(HOLDING_KINDS, x.kind) && typeof x.code === 'string', 'Einzelwert'); seen.add(x.id);
        ok((x.shares === undefined || cents(x.shares)) && (x.cost === undefined || cents(x.cost)), 'Einzelwert');
        ok(Array.isArray(x.values) && x.values.length > 0 && x.values.every((v, i) => isDate(v.date) && cents(v.cents) && (!i || x.values[i - 1].date < v.date)), 'Einzelwert');
      }
    }
    if (p.loan !== undefined) {
      const l = p.loan;
      ok(p.type === 'kredit' && l && Number.isInteger(l.rate) && l.rate >= 0 && l.rate < 100_000 && cents(l.payment) && isDate(l.fixedUntil), 'Kreditdaten');
      ok((l.disbursed === undefined || isDate(l.disbursed)) && ['extra', 'extraMax'].every((k) => l[k] === undefined || cents(l[k])), 'Kreditdaten');
    }
    if (p.bau !== undefined) {
      const b = p.bau, rate = (x) => x === undefined || (Number.isInteger(x) && x >= 0 && x < 100_000);
      ok(p.type === 'bausparer' && b && typeof b.tarif === 'string' && typeof b.gruppe === 'string' && (b.summe === undefined || (cents(b.summe) && b.summe > 0)) && rate(b.guthabenzins) && rate(b.darlehenszins) && rate(b.minPct), 'Bausparvertrag');
      ok(['bz', 'bzPrev', 'bzGoal', 'loanPayment', 'saving'].every((k) => b[k] === undefined || cents(b[k])) && ['bzDate', 'zuteilung'].every((k) => b[k] === undefined || isDate(b[k])), 'Bausparvertrag');
    }
    ok(Array.isArray(p.values) && p.values.every((v, i) => isDate(v.date) && cents(v.cents) && (!i || p.values[i - 1].date < v.date)), 'Werte');
  }
  for (const p of s.positions) ok(p.linkedTo === null || ids.has(p.linkedTo), 'Verknüpfung');
  for (const f of s.flows) ok(f && typeof f.id === 'string' && typeof f.name === 'string' && (f.positionId === null || ids.has(f.positionId)) && Object.hasOwn(KINDS, f.kind) && Object.hasOwn(INTERVALS, f.months) && (f.months === 0 ? EXTRA.includes(f.kind) && isDate(f.date) : f.date === undefined) && (f.month === undefined || (Number.isInteger(f.month) && f.month >= 1 && f.month <= 12)) && cents(f.cents), 'Zahlung');
  ok(s.settings && Object.hasOwn(THEMES, s.settings.theme) && Object.hasOwn(LOCK_MINUTES, s.settings.lock) && typeof s.settings.hide === 'boolean', 'Einstellungen');
  ok(s.lastBackup === null || isDate(s.lastBackup), 'Backup-Datum');
  return s;
}

export function toCsv(state) {
  // Führende Formelzeichen entschärfen, damit Excel Namen nicht ausführt.
  const q = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const num = (c) => (c / 100).toFixed(2).replace('.', ',');
  const rows = [['Art', 'Position', 'Typ', 'Bezeichnung', 'Datum/Rhythmus', 'Betrag EUR'].map(q).join(';')];
  for (const p of state.positions) for (const v of p.values)
    rows.push([q(sideOf(p) === 'debt' ? 'Schuld' : 'Vermögen'), q(p.name), q(labelOf(p)), q('Stand'), q(fmtDate(v.date)), num(v.cents)].join(';'));
  for (const p of state.positions) for (const x of p.holdings ?? []) for (const v of x.values)
    rows.push([q('Einzelwert'), q(p.name), q(HOLDING_KINDS[x.kind]), q(x.code ? `${x.name} (${x.code})` : x.name), q(fmtDate(v.date)), num(v.cents)].join(';'));
  for (const f of state.flows) {
    const p = state.positions.find((x) => x.id === f.positionId);
    rows.push([q(KINDS[f.kind]), q(p?.name ?? ''), q(p ? labelOf(p) : ''), q(f.name), q(f.months ? INTERVALS[f.months] : 'einmalig ' + fmtDate(f.date)), num(f.cents)].join(';'));
  }
  return '\ufeff' + rows.join('\r\n') + '\r\n';
}
