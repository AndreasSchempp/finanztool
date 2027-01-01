// Stufe 2: Kredit, Zinsbindung und Bausparer. Reine Modellrechnung ohne DOM, Beträge in Cent, Zinsen in Tausendstel Prozent.
import { addMonths, loanMonth, monthEnd, nextMonthEnd, positive, valueAt } from './model.js';

/** Kredit ab heute weiterrechnen: bis zum Ende der Zinsbindung und (bei gleichem Zins) bis zur Schuldenfreiheit. */
export function loanOutlook(p, today, extra = 0) {
  const { rate, payment, fixedUntil } = p.loan;
  const start = valueAt(p, today);
  if (start === null) return { error: 'Trage zuerst eine Restschuld ein.' };
  if (start > 0 && payment <= loanMonth(start, rate)) return { error: payment ? 'Die Rate deckt nicht einmal die Zinsen. Bitte Rate und Zins prüfen.' : 'Es fehlt noch die Monatsrate.' };
  let bal = start, d = today, atEnd = fixedUntil <= today ? start : null, interest = 0, paidExtra = 0;
  const points = [{ date: today, net: start }], years = new Map();
  for (let n = 0; n < 1200 && (bal > 0 || atEnd === null); n++) {
    d = nextMonthEnd(d);
    if (atEnd === null && d > fixedUntil) { atEnd = bal; if (!bal) break; }
    const z = loanMonth(bal, rate), before = bal;
    bal = Math.max(0, bal + z - payment);
    let s = 0;
    if (extra && d.slice(5, 7) === '12') { s = Math.min(extra, bal); bal -= s; }
    if (d <= fixedUntil) {
      interest += z; paidExtra += s;
      points.push({ date: d, net: bal });
      const y = d.slice(0, 4), e = years.get(y) ?? { year: y, interest: 0, repaid: 0, rest: 0 };
      e.interest += z; e.repaid += before - bal; e.rest = bal; years.set(y, e);
    }
    if (!bal) { atEnd ??= 0; break; }
  }
  return { start, atEnd, interest, paidExtra, points, years: [...years.values()], free: bal ? null : d };
}
/** Gleichbleibende Monatsrate, mit der ein Betrag nach n Monaten getilgt ist. */
export function annuity(cents, rate, n) {
  const i = rate / 1_200_000;
  return Math.ceil(i ? (cents * i) / (1 - (1 + i) ** -n) : cents / n);
}
/** Gesetzliches Kündigungsrecht (§ 489 BGB): zehn Jahre nach Vollauszahlung mit sechs Monaten Frist. */
export const earliestExit = (loan) => (loan.disbursed ? addMonths(loan.disbursed, 126) : null);

/** Voraussichtliche Zuteilung. Angabe der Bausparkasse geht vor, sonst Schätzung aus Mindestguthaben und Bewertungszahl. */
export function allotment(p, today) {
  const b = p.bau ?? {};
  if (b.zuteilung) return { date: b.zuteilung > today ? b.zuteilung : today, source: 'kasse', missing: [] };
  const missing = [], dates = [];
  if (positive(b.minPct) && positive(b.summe)) {
    const goal = Math.ceil((b.summe * b.minPct) / 100_000);
    let d = today, n = 0;
    while (n < 720 && (valueAt(p, d) ?? 0) < goal) { d = nextMonthEnd(d); n++; }
    if (n >= 720) return { date: null, source: 'schätzung', missing, reason: 'Mit der jetzigen Sparrate wird das Mindestguthaben nicht erreicht.' };
    dates.push(d);
  } else missing.push('Mindestguthaben');
  if (positive(b.bzGoal) && b.bz !== undefined && b.bzDate) {
    if (b.bz >= b.bzGoal) dates.push(today);
    else if (b.bzPrev !== undefined && b.bz > b.bzPrev) {
      const d = addMonths(b.bzDate, Math.ceil(((b.bzGoal - b.bz) / (b.bz - b.bzPrev)) * 12));
      dates.push(d > today ? d : today);
    } else missing.push('Bewertungszahl vom Vorjahr');
  } else missing.push('Bewertungszahl');
  return { date: dates.length ? dates.sort().at(-1) : null, source: 'schätzung', missing };
}
/** Was ein Bausparer an einem Stichtag zur Ablösung beitragen kann. */
export function contribution(p, date, today) {
  const a = allotment(p, today), saved = valueAt(p, date) ?? 0;
  const ready = !!a.date && a.date <= date && !a.missing.length;
  const loan = ready && p.bau?.summe ? Math.max(0, p.bau.summe - saved) : 0;
  return { allot: a, saved, ready, loan, total: saved + loan, payment: loan ? p.bau.loanPayment : 0 };
}
/** Verteilt die Beiträge auf die Restschuld: erst alle Guthaben, dann Bauspardarlehen nach Bedarf. */
export function coverage(rest, list) {
  const saved = list.reduce((s, c) => s + c.saved, 0), loans = list.reduce((s, c) => s + c.loan, 0);
  const usedSaved = Math.min(rest, saved), usedLoan = Math.min(rest - usedSaved, loans);
  const payments = usedLoan ? list.filter((c) => c.loan) : [];
  return { saved, loans, usedSaved, usedLoan, open: rest - usedSaved - usedLoan, payment: payments.every((c) => positive(c.payment)) ? payments.reduce((s, c) => s + c.payment, 0) : null };
}
export { monthEnd };
