// Frei erfundene Beispieldaten, relativ zum heutigen Datum.
import { deriveDepot, emptyState, iso } from './model.js';

export function demoState(now = new Date()) {
  const s = emptyState();
  s.sample = true;
  const N = 13; // Quartalswerte über drei Jahre
  const dates = Array.from({ length: N }, (_, i) => iso(new Date(now.getFullYear(), now.getMonth() - (N - 1 - i) * 3, 1)));
  const etf = [18200, 20100, 21900, 21300, 24600, 27400, 28100, 31900, 30700, 34800, 38200, 40100, 43500];
  const pos = (id, type, name, liquid, f, linkedTo = null) =>
    s.positions.push({ id, type, name, liquid, linkedTo, category: '', note: '', values: dates.map((date, i) => ({ date, cents: f(i) })).filter((v) => v.cents !== null).map((v) => ({ ...v, cents: Math.round(v.cents * 100) })) });
  pos('demo-wohnung', 'wohnung', 'Wohnung', false, (i) => (i % 4 ? null : 340000 + i * 1250));
  const depot = (id, name, list) => {
    pos(id, 'etf', name, true, () => 0);
    const p = s.positions.at(-1);
    p.holdings = list.map(([n, kind, code, shares, cost, f], k) => ({ id: `${id}-${k}`, name: n, kind, code, shares: shares * 1e6, cost: cost * 100, values: dates.map((date, i) => ({ date, cents: Math.round(f(i) * 100) })) }));
    deriveDepot(p);
  };
  depot('demo-etf', 'Depot A', [['Welt-ETF', 'etf', 'XX0000000017', 300, 22500, (i) => etf[i] * 0.7], ['Schwellenländer-ETF', 'etf', 'XX0000000025', 180, 6100, (i) => etf[i] * 0.15], ['Beispiel AG', 'aktie', 'XX0000000033', 45, 7000, (i) => etf[i] * 0.15]]);
  depot('demo-depot2', 'Depot B', [['Welt-ETF', 'etf', 'XX0000000017', 98.5, 8200, (i) => 4000 + i * 500], ['Muster SE', 'aktie', 'XX0000000041', 20, 1300, (i) => 1000 + i * 50]]);
  pos('demo-bausparer', 'bausparer', 'Bausparer', false, (i) => 9000 + i * 750);
  s.positions.at(-1).bau = { tarif: 'Mustertarif', gruppe: 'Standard', summe: 50_000_00, guthabenzins: 100, darlehenszins: 1950 };
  pos('demo-bausparer2', 'bausparer', 'Bausparer 2', false, (i) => 2000 + i * 300);
  s.positions.at(-1).bau = { tarif: 'Mustertarif', gruppe: 'Schnell', summe: 20_000_00, guthabenzins: 50, darlehenszins: 2350 };
  pos('demo-stellplatz', 'stellplatz', 'Stellplatz Bodensee', false, (i) => (i % 4 ? null : 14000 - i * 250));
  pos('demo-kredit', 'kredit', 'Wohnungskredit', false, (i) => 238000 - i * 1650, 'demo-wohnung');
  const flow = (id, positionId, name, kind, eur, months) => s.flows.push({ id, positionId, name, kind, cents: eur * 100, months });
  flow('d0', null, 'Gehalt', 'einkommen', 3400, 1);
  flow('d9', null, 'Jahresbonus', 'bonus', 2500, 12);
  s.flows.at(-1).month = 3;
  flow('d10', null, 'Geschenk', 'zufluss', 300, 0);
  s.flows.at(-1).date = iso(new Date(now.getFullYear(), now.getMonth() - 2, 15));
  flow('d8', null, 'Lebenshaltung (geschätzt)', 'kosten', 900, 1);
  flow('d1', 'demo-wohnung', 'Hausgeld', 'kosten', 290, 1);
  flow('d2', 'demo-wohnung', 'Grundsteuer', 'kosten', 96, 3);
  flow('d3', 'demo-stellplatz', 'Pacht', 'kosten', 1800, 12);
  flow('d4', 'demo-stellplatz', 'Versicherung Wohnwagen', 'kosten', 240, 12);
  flow('d5', 'demo-kredit', 'Kreditrate', 'rate', 1050, 1);
  flow('d6', 'demo-etf', 'Sparplan', 'sparen', 400, 1);
  flow('d7', 'demo-bausparer', 'Sparrate', 'sparen', 250, 1);
  return s;
}
