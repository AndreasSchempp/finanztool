import { fmtDate } from './model.js';
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs, text) => {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text !== undefined) n.textContent = text;
  return n;
};
function ticks(lo, hi) {
  const raw = Math.max(hi - lo, 100_00) / 3, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw);
  const out = [];
  for (let v = Math.floor(lo / step) * step; ; v += step) { out.push(v); if (v >= hi) return out; }
}
const short = (c, max) => (max >= 10_000_00 ? (c / 100_000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Tsd.' : (c / 100).toLocaleString('de-DE'));

/** Linie mit Fadenkreuz (Finger, Maus, Pfeiltasten). Der gewählte Wert steht über dem Diagramm. */
export function lineChart(points, width, { name, eur, hide, first = false }) {
  const H = 200, L = hide ? 8 : 62, R = 14, T = 12, B = 26, W = Math.max(280, width);
  const vals = points.map((p) => p.net), ys = ticks(Math.min(...vals), Math.max(...vals));
  const t = points.map((p) => Date.parse(p.date));
  const x = (i) => L + ((t[i] - t[0]) / (t.at(-1) - t[0])) * (W - L - R);
  const y = (v) => T + (1 - (v - ys[0]) / (ys.at(-1) - ys[0])) * (H - T - B);
  const last = points.length - 1;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', tabindex: 0,
    'aria-label': `${name}: von ${eur(vals[0])} am ${fmtDate(points[0].date)} bis ${eur(vals[last])} am ${fmtDate(points[last].date)}` });
  const max = Math.max(...ys.map(Math.abs));
  for (const v of ys) {
    svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }));
    if (!hide) svg.append(el('text', { x: L - 8, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, short(v, max)));
  }
  const label = (i, anchor) => svg.append(el('text', { x: x(i), y: H - 6, class: 'tick', 'text-anchor': anchor }, points[i].date.slice(5, 7) + '/' + points[i].date.slice(0, 4)));
  label(0, 'start'); label(last, 'end');
  svg.append(el('path', { d: points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.net).toFixed(1)}`).join(''), class: 'line' }));
  const cross = el('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' });
  const dot = el('circle', { r: 5, class: 'dot' });
  svg.append(cross, dot);

  const wrap = document.createElement('div'); wrap.className = 'chartwrap';
  const tip = document.createElement('div'); tip.className = 'tip';
  tip.setAttribute('aria-live', 'polite');
  wrap.append(tip, svg);
  const rest = first ? 0 : last; // Ruheposition: heute (bei Prognosen der Anfang)
  let cur = rest;
  const show = (i, active) => {
    cur = i;
    dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(points[i].net));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
    cross.setAttribute('visibility', active ? 'visible' : 'hidden');
    const b = document.createElement('strong'); b.textContent = eur(points[i].net);
    const s = document.createElement('span'); s.textContent = fmtDate(points[i].date);
    tip.replaceChildren(b, s);
  };
  const at = (e) => {
    const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    for (let i = 1; i <= last; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    show(best, true);
  };
  svg.addEventListener('pointerdown', at);
  svg.addEventListener('pointermove', at);
  svg.addEventListener('pointerleave', () => show(rest, false));
  svg.addEventListener('blur', () => show(rest, false));
  svg.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); show(Math.min(last, Math.max(0, cur + d)), true); }
  });
  show(rest, false);
  return wrap;
}
