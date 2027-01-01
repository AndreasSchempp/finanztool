import * as M from './model.js';
import * as C from './crypto.js';
import * as S from './store.js';
import * as P from './plan.js';
import * as Bio from './bio.js';
import { demoState } from './demo.js';
import { lineChart } from './chart.js';

const PREVIEW = document.documentElement.dataset.vorschau !== undefined; // Vorschau speichert grundsätzlich nichts
const $app = document.getElementById('app'), $toast = document.getElementById('toast');

// Entschlüsselte Daten und Schlüssel leben nur hier im Arbeitsspeicher.
let state = null, session = null, rev = null, demo = false, storageOk = true;
let lastActive = Date.now(), queue = Promise.resolve(), waitingSw = null, bio = null, bioOk = false;

// ---------- Helfer ----------
/** Baut Elemente nur über textContent/append: eingegebene Namen können nie als HTML laufen. */
function h(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return n;
}
let toastTimer;
function toast(msg) { $toast.textContent = msg; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($toast.textContent = ''), 4500); }
const btn = (text, onclick, className = '') => h('button', { type: 'button', className, onclick }, text);
const field = (label, input, hint) => {
  const note = hint && h('span', { className: 'hint' }, hint);
  if (input.type !== 'password') return h('label', null, label, input, note);
  // Passwortfeld mit Auge. Ausschneiden und Kopieren erlaubt der Browser nur bei sichtbarem Text, Einfügen immer.
  input.id = 'pw-' + M.newId();
  const eye = h('button', { type: 'button', className: 'eye', onclick: () => set(input.type === 'password'), onpointerdown: (e) => e.preventDefault() }); // Tastatur bleibt offen
  const set = (visible) => {
    input.type = visible ? 'text' : 'password';
    eye.replaceChildren(icon(visible ? 'augezu' : 'auge'));
    eye.setAttribute('aria-label', visible ? 'Passwort verbergen' : 'Passwort anzeigen');
  };
  set(false);
  input.addEventListener('verbergen', () => set(false));
  return h('div', { className: 'pw' }, h('label', { htmlFor: input.id }, label), h('div', { className: 'pwbox' }, input, eye), note);
};
const hidePasswords = (root) => root.querySelectorAll('.pw input').forEach((i) => i.dispatchEvent(new Event('verbergen')));
const check = (label, input) => h('label', { className: 'check' }, input, h('span', null, label));
const select = (opts, value) => { const s = h('select', null, Object.entries(opts).map(([v, t]) => h('option', { value: v }, t))); s.value = value; return s; };
const pw = (auto) => h('input', { type: 'password', autocomplete: auto, required: true, spellcheck: false, autocapitalize: 'none' });
const amount = (cents) => h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', required: true, placeholder: 'z. B. 1.250,50', value: cents === undefined ? '' : M.amountInput(cents) });
const freeDate = (v) => h('input', { type: 'date', value: v ?? '' }); // darf in der Zukunft liegen
const dateInput = (v = M.today()) => h('input', { type: 'date', max: M.today(), required: true, value: v });

function readAmount(input) {
  const c = M.parseAmount(input.value);
  if (c === null) throw new Error('Bitte einen Betrag eingeben, z. B. 1.250,50 (ohne Minuszeichen).');
  return c;
}
function readDate(input) {
  if (!M.isDate(input.value)) throw new Error('Bitte ein gültiges Datum wählen.');
  if (input.value > M.today()) throw new Error('Das Datum darf nicht in der Zukunft liegen.');
  return input.value;
}
function readName(input) { const s = input.value.trim(); if (!s) throw new Error('Bitte einen Namen eingeben.'); return s; }
function readNewPassword(a, b) {
  if ([...a.value].length < 12) throw new Error('Bitte mindestens 12 Zeichen verwenden.');
  if (a.value !== b.value) throw new Error('Die Passwörter stimmen nicht überein.');
  return a.value;
}

/** Formular mit Fehleranzeige und Schutz vor Doppelklick. */
function form(kids, submitText, onsubmit, extra, danger) {
  const err = h('p', { className: 'error', role: 'alert', hidden: true });
  const go = h('button', { type: 'submit', className: danger ? 'danger' : 'primary' }, submitText);
  return h('form', { noValidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    hidePasswords(e.target);
    go.disabled = true; err.hidden = true; go.textContent = 'Einen Moment …';
    try { await onsubmit(); }
    catch (x) { err.textContent = x.message || 'Unbekannter Fehler.'; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); }
    finally { go.disabled = false; go.textContent = submitText; }
  } }, kids, err, h('div', { className: 'row2' }, extra, go));
}
function dialog(title, kids, submitText, onsubmit, danger) {
  const d = h('dialog', { 'aria-label': title });
  d.append(h('h1', null, title), form(kids, submitText, async () => { await onsubmit(); d.close(); }, btn('Abbrechen', () => d.close()), danger));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
function pickFile() {
  return new Promise((res) => {
    const i = h('input', { type: 'file', hidden: true, onchange: () => { res(i.files[0] ?? null); i.remove(); }, oncancel: () => { res(null); i.remove(); } });
    document.body.append(i); i.click();
  });
}
async function readBackup() {
  const f = await pickFile();
  if (!f) return null;
  try {
    if (f.size > 20_000_000) throw 0;
    return C.checkEnvelope(JSON.parse(await f.text()));
  } catch { toast('Das ist keine gültige Backup-Datei dieser App.'); return null; }
}

// ---------- Symbole ----------
const ICONS = {
  home: 'M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-6h4v6', wohnung: 'M5 21V4h10v17M15 9h4v12M3 21h18M8.5 8h3M8.5 12h3M8.5 16h3',
  stellplatz: 'M3 16V8a2 2 0 0 1 2-2h11a4 4 0 0 1 4 4v6h1.5M3 16h3M10 16h10M8 18.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4M6 9.5h5v2.5H6zM14 9.5h3V16',
  etf: 'M4 19h16M5 15l4.5-5 4 3L20 6M15.5 6H20v4.5', bausparer: 'M4 11 12 5l8 6M6 10v9h12v-9M12 11.5v5M9.5 14h5',
  konto: 'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-3v3M16.5 13.5h.01', sonstiges: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  kredit: 'M3 6h18v12H3zM3 10h18M6.5 14.5h4', schuld: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  liste: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', wiederholen: 'M4 11a7 7 0 0 1 12-4.5L19 9M19 4v5h-5M20 13a7 7 0 0 1-12 4.5L5 15M5 20v-5h5',
  mehr: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  weiter: 'M9 5l7 7-7 7', auge: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6', augezu: 'M4 4l16 16M9.5 6A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.7M6.3 7.7A17 17 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4-1M10 10a3 3 0 0 0 4 4',
  schloss: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', stift: 'M4 20l1-4L16 5l3 3L8 19z', plus: 'M12 5v14M5 12h14',
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'icon'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICONS[name]); s.append(p);
  return s;
}
const badge = (p) => h('span', { className: 'badge' + (M.sideOf(p) === 'debt' ? ' debt' : '') }, icon(p.type));
const iconBtn = (name, label, onclick) => h('button', { type: 'button', className: 'iconbtn', 'aria-label': label, title: label, onclick }, icon(name));
/** Beträge in der Anzeige; verborgen, solange das Auge geschlossen ist. */
const eur = (c) => (state?.settings.hide ? '•••• €' : M.eur(c));
const eur2 = (c) => (state?.settings.hide ? '•••• €' : M.eur2(c));
const setting = (patch) => mutate((s) => Object.assign(s.settings, patch), true).catch((e) => toast(e.message));

// ---------- Tresor ----------
/** Einziger Weg, Daten zu ändern: Kopie ändern, prüfen, verschlüsselt speichern, erst dann übernehmen. */
function mutate(fn, isBackup = false) {
  const run = queue.then(async () => {
    if (!state) throw new Error('Die App ist gesperrt.');
    const next = structuredClone(state);
    fn(next);
    if (!isBackup) next.changed = true;
    M.syncPlans(next);
    M.validate(next);
    let env = null;
    if (!demo) {
      const s = session;
      env = await C.seal(s, next);
      try { rev = await S.save(env, rev); }
      catch (e) { if (e instanceof S.Conflict) { lock(); toast(e.message); } throw e; }
      if (session !== s) return env; // zwischenzeitlich gesperrt: gespeichert, aber nicht wieder einblenden
    }
    state = next;
    render();
    return env;
  });
  queue = run.catch(() => {});
  return run;
}
function enter(newState, newSession, newRev, isDemo = false) {
  state = newState; session = newSession; rev = newRev; demo = isDemo; lastActive = Date.now();
  if (!isDemo) navigator.storage?.persist?.().catch(() => {});
  if (location.hash && location.hash !== '#/') location.hash = '#/'; else render();
  scrollTo(0, 0);
}
function lock() {
  state = session = rev = null; demo = false;
  document.querySelectorAll('dialog').forEach((d) => d.remove());
  document.documentElement.dataset.theme = 'system';
  $app.replaceChildren();
  start();
}
function checkIdle() { if (state && !demo && Date.now() - lastActive > state.settings.lock * 60_000) { lock(); toast('Automatisch gesperrt.'); } }
for (const ev of ['pointerdown', 'keydown', 'scroll']) addEventListener(ev, () => { checkIdle(); lastActive = Date.now(); }, { passive: true, capture: true });
setInterval(checkIdle, 10_000);
document.addEventListener('visibilitychange', () => { document.body.classList.toggle('verdeckt', document.hidden); if (document.hidden) hidePasswords(document); if (!document.hidden) checkIdle(); });

async function start() {
  let rec = null; bio = null;
  storageOk = !PREVIEW && isSecureContext && !!globalThis.crypto?.subtle;
  if (storageOk) try { rec = await S.load(); bio = rec && (await S.loadBio()); if (bio && bio.forSalt !== rec.envelope.salt) { S.saveBio(null).catch(() => {}); bio = null; } bioOk = await Bio.available(); } catch { storageOk = false; }
  if (state) return;
  const page = h('div', { className: 'start' }, h('div', { className: 'brand' }, icon('etf')), h('h1', null, 'Finanztool'), h('p', { className: 'muted' }, 'Dein Vermögen im Blick. Verschlüsselt, offline, nur auf deinem Gerät.'));
  if (rec) page.append(unlockCard(rec));
  else if (storageOk) page.append(createCard());
  else page.append(h('div', { className: 'notice' }, PREVIEW ? 'Dies ist die Vorschau. Sie speichert nichts: Bitte nur mit den Beispieldaten ausprobieren.' : 'Hier kann die App nicht sicher speichern. Sie braucht eine https-Adresse und einen Browser mit aktivem Speicher (kein privates Fenster).'));
  page.append(h('div', { className: 'stack' },
    btn('Demo ansehen (speichert nichts)', () => enter(demoState(), null, null, true), rec || storageOk ? '' : 'primary'),
    storageOk && btn('Backup wiederherstellen', () => restore(!!rec)),
    rec && btn('Passwort vergessen: alles löschen', wipeDialog, 'link danger')));
  $app.replaceChildren(page);
  if (!bio) page.querySelector('input')?.focus(); // mit Fingerabdruck soll die Tastatur nicht aufspringen
}
function unlockCard(rec) {
  const p = pw('current-password');
  const finish = async (r) => {
    // Frisch lesen: Ein anderes Fenster könnte inzwischen gespeichert haben.
    const now = await S.load();
    if (now?.rev !== rec.rev) { await start(); throw new S.Conflict(); }
    enter(M.validate(r.data), r.session, rec.rev);
  };
  return h('div', { className: 'card' }, h('h2', null, 'Entsperren'), bio && form([], 'Mit Fingerabdruck entsperren', async () => finish(await C.openWithSecret(bio, rec.envelope, await Bio.secret(bio.id, bio.salt)))),
    bio && h('p', { className: 'muted or' }, 'oder mit Passwort'),
    form([field('Passwort', p)], bio ? 'Mit Passwort entsperren' : 'Entsperren', async () => finish(await C.open(p.value, rec.envelope))));
}
function createCard() {
  const a = pw('new-password'), b = pw('new-password');
  const sample = h('input', { type: 'checkbox', checked: true }), know = h('input', { type: 'checkbox' });
  return h('div', { className: 'card' }, h('h2', null, 'Neu anlegen'),
    h('p', { className: 'muted' }, 'Deine Daten werden mit diesem Passwort verschlüsselt und bleiben auf diesem Gerät.'),
    form([field('Passwort', a, 'Mindestens 12 Zeichen. Gut sind fünf oder mehr zufällige Wörter.'), field('Passwort wiederholen', b),
      check('Mit erfundenen Beispieldaten starten', sample),
      check('Mir ist klar: Ohne Passwort sind die Daten unwiederbringlich verloren.', know)], 'Anlegen', async () => {
      const pass = readNewPassword(a, b);
      if (!know.checked) throw new Error('Bitte den Hinweis zum Passwort bestätigen.');
      if (await S.load()) { await start(); throw new S.Conflict(); }
      const s = await C.newSession(pass), st = sample.checked ? demoState() : M.emptyState();
      enter(st, s, await S.save(await C.seal(s, st), null));
    }));
}
async function restore(replaces) {
  const env = await readBackup();
  if (!env) return;
  const p = pw('current-password');
  dialog('Backup wiederherstellen', [
    replaces && h('p', { className: 'notice' }, 'Das ersetzt alle Daten, die jetzt in der App gespeichert sind.'),
    field('Passwort des Backups', p, 'Es gilt das Passwort von damals, als das Backup entstand.')],
  replaces ? 'Daten ersetzen' : 'Wiederherstellen', async () => {
    const r = await C.open(p.value, env);
    const st = M.validate(r.data);
    enter(st, r.session, await S.save(await C.seal(r.session, st), null));
    await disableBio(); render();
    toast('Backup wiederhergestellt.');
  });
}
function wipeDialog() {
  const t = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none' });
  dialog('Alles löschen', [h('p', null, 'Alle Daten in dieser App werden gelöscht. Deine Backup-Dateien bleiben erhalten.'), field('Zur Bestätigung „löschen“ eintippen', t)], 'Endgültig löschen', async () => {
    if (t.value.trim().toLowerCase() !== 'löschen') throw new Error('Bitte „löschen“ eintippen.');
    await disableBio(); await S.wipe(); lock(); toast('Alle Daten gelöscht.');
  }, true);
}
function enableBio() {
  const p = pw('current-password');
  dialog('Fingerabdruck einrichten', [
    h('p', { className: 'notice' }, 'Wer die Displaysperre deines Handys kennt (PIN oder Muster), kann die App dann meist auch öffnen.'),
    h('p', { className: 'muted' }, 'Dein Passwort brauchst du weiterhin, etwa für Backups oder ein neues Handy. Dein Fingerabdruck verlässt das Handy nicht, die App sieht ihn nie. Es entsteht ein Passkey namens „Finanztool“ in deinem Passwortmanager.'),
    field('Passwort zur Bestätigung', p)], 'Einrichten', async () => {
    const env = (await S.load()).envelope;
    await C.open(p.value, env); // erst das Passwort prüfen, dann den Passkey anlegen
    const r = await Bio.register();
    try { const neu = { id: r.id, salt: r.salt, forSalt: env.salt, ...(await C.wrapKey(p.value, env, r.secret)) }; await S.saveBio(neu); bio = neu; }
    catch (e) { Bio.forget(r.id); throw e; }
    render(); toast('Fingerabdruck eingerichtet.');
  });
}
async function disableBio() {
  const old = bio;
  await S.saveBio(null); bio = null;
  if (old) Bio.forget(old.id);
}
async function backup() {
  try {
    const env = await mutate((s) => { s.lastBackup = M.today(); s.changed = false; }, true);
    if (!session) return;
    M.validate(await C.unseal(session, env)); // Selbsttest vor dem Herausgeben
    download(`finanztool-backup-${M.today()}.json`, JSON.stringify(env), 'application/json');
    toast('Backup erstellt. Kopiere es am besten auf ein zweites Gerät.');
  } catch (e) { toast(e.message); }
}
async function checkBackup() {
  const env = await readBackup();
  if (!env) return;
  const p = pw('current-password');
  dialog('Backup prüfen', [h('p', { className: 'muted' }, 'Die Datei wird nur gelesen, deine Daten ändern sich nicht.'), field('Passwort des Backups', p)], 'Prüfen', async () => {
    const s = M.validate((await C.open(p.value, env)).data);
    toast(`Backup in Ordnung: ${s.positions.length} Positionen, ${s.flows.length} Zahlungen${s.lastBackup ? ', vom ' + M.fmtDate(s.lastBackup) : ''}.`);
  });
}
function changePassword() {
  const o = pw('current-password'), a = pw('new-password'), b = pw('new-password');
  dialog('Passwort ändern', [field('Bisheriges Passwort', o), field('Neues Passwort', a, 'Mindestens 12 Zeichen.'), field('Neues Passwort wiederholen', b),
    h('p', { className: 'muted' }, 'Ältere Backups behalten ihr altes Passwort. Erstelle danach ein neues Backup.')], 'Ändern', async () => {
    const pass = readNewPassword(a, b);
    await C.open(o.value, (await S.load()).envelope);
    const neu = await C.newSession(pass), alt = session;
    if (!alt) throw new Error('Die App ist gesperrt.');
    session = neu;
    try { await mutate(() => {}); } catch (e) { if (session === neu) session = alt; throw e; }
    const had = bio; await disableBio(); render();
    toast(had ? 'Passwort geändert. Den Fingerabdruck bitte neu einrichten.' : 'Passwort geändert.');
  });
}

// ---------- Ansichten ----------
const TABS = { '': 'Überblick', positionen: 'Positionen', kosten: 'Zahlungen', mehr: 'Mehr' };
const TAB_ICONS = { '': 'home', positionen: 'liste', kosten: 'wiederholen', mehr: 'mehr' };
const RANGES = { 1: '1 Jahr', 3: '3 Jahre', 0: 'Alles' };
let range = '0';
const head = (title) => h('header', { className: 'head' }, h('h1', null, title), h('div', null,
  iconBtn(state.settings.hide ? 'augezu' : 'auge', state.settings.hide ? 'Beträge anzeigen' : 'Beträge verbergen', () => setting({ hide: !state.settings.hide })),
  !demo && iconBtn('schloss', 'App sperren', lock)));
function render() {
  if (!state) return;
  document.documentElement.dataset.theme = state.settings.theme;
  const [, tab = '', id] = location.hash.split('/');
  const view = tab === 'positionen' && id === 'einzelwerte' ? einzelwerte() : tab === 'positionen' && id ? detail(id) : ({ positionen, kosten, mehr }[tab] ?? overview)();
  $app.replaceChildren(
    demo && h('div', { className: 'notice' }, 'Demo: erfundene Zahlen, nichts wird gespeichert.', btn('Demo beenden', lock)),
    !demo && state.sample && tab !== 'mehr' && h('div', { className: 'notice' }, 'Beispieldaten: Alle Zahlen sind erfunden.', btn('Entfernen', () => (location.hash = '#/mehr'))),
    waitingSw && h('div', { className: 'notice' }, 'Eine neue App-Version ist bereit.', btn('Jetzt aktualisieren', () => { updating = true; waitingSw.postMessage('aktualisieren'); })),
    ...[view].flat(Infinity).filter(Boolean),
    h('nav', { 'aria-label': 'Hauptmenü' }, h('div', null, Object.entries(TABS).map(([k, t]) => { const a = h('a', { href: '#/' + k }, icon(TAB_ICONS[k]), t); if (k === (tab in TABS ? tab : '')) a.setAttribute('aria-current', 'page'); return a; }))));
  // Diagramme brauchen die echte Breite und entstehen daher erst jetzt.
  const fore = document.getElementById('prognose');
  if (fore) fore.replaceWith(lineChart(forecast, fore.clientWidth, { name: 'Restschuld bis zum Ende der Zinsbindung', eur, hide: state.settings.hide, first: true }));
  const slot = document.getElementById('verlauf');
  if (!slot) return;
  const p = state.positions.find((x) => x.id === id);
  const pts = p ? p.values.filter((v) => v.date <= M.today()).map((v) => ({ date: v.date, net: v.cents })) : rangePoints();
  slot.replaceWith(lineChart(pts, slot.clientWidth, { name: p ? p.name : 'Nettovermögen', eur, hide: state.settings.hide }));
}
$app.replaceChildren = function (...kids) { Element.prototype.replaceChildren.apply(this, kids.filter(Boolean)); };
addEventListener('hashchange', () => { document.querySelectorAll('dialog').forEach((d) => d.close()); render(); scrollTo(0, 0); });
let resizeT, lastW = innerWidth;
addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(resizeT); resizeT = setTimeout(render, 150); });

const latest = (p) => p.values.findLast((v) => v.date <= M.today());
function backupNotice() {
  if (demo || state.sample || !state.changed || !state.positions.length) return null;
  const old = !state.lastBackup || (Date.now() - Date.parse(state.lastBackup)) / 864e5 >= 30;
  return old && h('div', { className: 'notice' }, state.lastBackup ? `Dein letztes Backup ist vom ${M.fmtDate(state.lastBackup)}. ` : 'Du hast noch kein Backup. Geht das Handy verloren, sind die Daten weg.', btn('Backup erstellen', backup));
}
function rangePoints() {
  const all = M.series(state, M.today());
  if (range === '0') return all;
  let from = M.today(); for (let i = 0; i < Number(range); i++) from = M.yearBefore(from);
  const cut = all.filter((p) => p.date >= from);
  return cut.length > 1 ? cut : all;
}
function overview() {
  if (!state.positions.length) return [head('Überblick'), h('div', { className: 'card' }, h('h2', null, 'Womit möchtest du starten?'), h('p', { className: 'muted' }, 'Du kannst alles später ändern und eigene Kategorien vergeben.'),
    h('div', { className: 'pick' }, Object.entries(M.TYPES).map(([k, t]) => h('button', { type: 'button', onclick: () => editPosition(null, k) }, icon(k), t.label))))];
  const d = M.today(), t = M.totals(state, d), ch = M.yearChange(state, d), pts = rangePoints();
  const rows = state.positions.map((p) => ({ p, v: M.valueAt(p, d) ?? 0, debt: M.sideOf(p) === 'debt' })).sort((a, b) => a.debt - b.debt || b.v - a.v);
  const max = Math.max(1, ...rows.map((r) => r.v));
  const fig = (label, c) => h('div', null, h('span', null, label), h('strong', null, eur(c)));
  return [head('Überblick'), backupNotice(),
    h('section', { className: 'top' }, h('div', { className: 'lbl' }, 'Nettovermögen'), h('div', { className: 'hero' }, eur(t.net)),
      h('div', { className: 'delta' }, ch === null ? 'Vermögen minus Schulden' : `${ch >= 0 ? '▲ +' : '▼ −'}${eur(Math.abs(ch))} in 12 Monaten`),
      h('div', { className: 'figs' }, fig('Frei verfügbar', t.liquid), fig('Gebunden', t.assets - t.liquid), fig('Schulden', t.debts)),
      h('button', { type: 'button', className: 'light', onclick: () => quickUpdate() }, icon('stift'), 'Werte aktualisieren')),
    ...state.positions.filter((p) => p.loan && p.loan.fixedUntil > d).map((p) => fixedSummary(p, d)),
    h('div', { className: 'card' }, h('h2', null, 'Entwicklung'),
      pts.length < 2 ? h('p', { className: 'muted' }, 'Der Verlauf erscheint, sobald Werte von mindestens zwei Zeitpunkten vorliegen.') : [
        h('div', { className: 'chips', role: 'group', 'aria-label': 'Zeitraum' }, ['1', '3', '0'].map((k) => h('button', { type: 'button', 'aria-pressed': String(range === k), onclick: () => { range = k; render(); } }, RANGES[k]))),
        h('div', { id: 'verlauf' }),
        h('details', null, h('summary', null, 'Als Tabelle'), h('table', null, h('thead', null, h('tr', null, ['Stand', 'Vermögen', 'Schulden', 'Netto'].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', null, pts.toReversed().map((p) => h('tr', null, h('td', null, M.fmtDate(p.date)), [p.assets, p.debts, p.net].map((c) => h('td', null, eur(c)))))))),
        h('p', { className: 'muted small' }, 'Jede Position zählt ab ihrem ersten erfassten Wert.')]),
    h('div', { className: 'card' }, h('h2', null, 'Aufteilung'), h('div', { className: 'legend' }, h('span', null, h('i'), 'Vermögen'), t.debts > 0 && h('span', null, h('i', { className: 'debt' }), 'Schulden')),
      rows.map(({ p, v, debt }) => { const f = h('span', { className: 'fill' + (debt ? ' debt' : '') }); f.style.width = (v / max) * 100 + '%'; return h('button', { type: 'button', className: 'bar', onclick: () => (location.hash = '#/positionen/' + p.id) }, badge(p), h('span', { className: 'grow' }, h('span', { className: 'between' }, h('span', null, p.name), h('span', { className: 'num' }, eur(v))), v > 0 && f)); }))];
}
function positionen() {
  const d = M.today(), t = M.totals(state, d);
  const group = (title, side, sum) => { const ps = state.positions.filter((p) => M.sideOf(p) === side); return ps.length > 0 && h('div', { className: 'card' }, h('h2', null, title), h('ul', { className: 'list' }, ps.map((p) => h('li', null, h('button', { type: 'button', className: 'item', onclick: () => (location.hash = '#/positionen/' + p.id) }, badge(p), h('span', { className: 'grow' }, p.name, h('small', null, `${M.labelOf(p)}${p.bau?.tarif || p.bau?.gruppe ? ' · ' + [p.bau.tarif, p.bau.gruppe].filter(Boolean).join(' ') : ''}${latest(p) ? (M.isProjected(p) ? ' · berechnet' : ' · Stand ' + M.fmtDate(latest(p).date)) : ' · noch kein Wert'}`)), h('span', { className: 'num' }, eur(M.valueAt(p, d) ?? 0)))))), h('div', { className: 'sum' }, h('span', null, 'Summe'), h('span', { className: 'num' }, eur(sum)))); };
  return [head('Positionen'), state.positions.some((p) => p.holdings) && h('div', { className: 'stack gap2' }, btn('Alle ETFs und Aktien ansehen', () => (location.hash = '#/positionen/einzelwerte'))), group('Vermögen', 'asset', t.assets), group('Schulden', 'debt', t.debts), h('div', { className: 'stack' }, btn('Position hinzufügen', () => editPosition(), 'primary'))];
}
function detail(id) {
  const p = state.positions.find((x) => x.id === id), d = M.today();
  if (!p) return [h('h1', null, 'Position nicht gefunden'), btn('Zur Liste', () => (location.hash = '#/positionen'))];
  const v = M.valueAt(p, d) ?? 0, debt = M.linkedDebts(state, id, d), target = state.positions.find((x) => x.id === p.linkedTo);
  const flows = state.flows.filter((f) => f.positionId === id);
  return [btn('‹ Alle Positionen', () => (location.hash = '#/positionen'), 'link'), h('header', { className: 'head' }, badge(p), h('h1', { className: 'grow' }, p.name)),
    h('div', { className: 'card' }, h('div', { className: 'muted' }, M.sideOf(p) === 'debt' ? 'Restschuld' : 'Aktueller Wert'), h('div', { className: 'hero' }, eur(v)),
      h('p', { className: 'muted' }, M.labelOf(p)),
      debt > 0 && h('p', null, `Dein Anteil: ${eur(v - debt)} (Wert minus ${eur(debt)} Restschuld)`), target && h('p', { className: 'muted' }, `Gehört zu: ${target.name}`),
      M.sideOf(p) === 'asset' && h('p', { className: 'muted' }, p.liquid ? 'Zählt als frei verfügbar.' : 'Zählt als gebundenes Vermögen.'),
      M.isProjected(p) && latest(p) && h('p', { className: 'muted' }, `Automatisch berechnet ab deiner Eingabe vom ${M.fmtDate(latest(p).date)}.`),
      p.bau && bauInfo(p.bau, v),
      p.note && h('p', { className: 'note' }, p.note),
      h('div', { className: 'row2' }, btn(p.holdings ? 'Werte aktualisieren' : 'Neuer Wert', () => (p.holdings ? quickUpdate(p.id) : editValue(p)), 'primary'), btn('Bearbeiten', () => editPosition(p)))),
    p.type === 'etf' && holdingsCard(p, v, d),
    p.type === 'kredit' && loanCards(p, d),
    p.type === 'bausparer' && allotCard(p, d),
    p.values.filter((x) => x.date <= d).length > 1 && h('div', { className: 'card' }, h('h2', null, 'Entwicklung'), h('div', { id: 'verlauf' })),
    h('div', { className: 'card' }, h('h2', null, 'Werte'), p.values.length ? valueList(p) : h('p', { className: 'muted' }, 'Noch keine Werte erfasst.')),
    h('div', { className: 'card' }, h('h2', null, 'Regelmäßige Zahlungen'), flowList(flows), btn('Zahlung hinzufügen', () => editFlow(null, id)))];
}
// ---------- Kredit und Bausparer ----------
let forecast = [], years = 15;
const leftOut = new Set(); // Bausparer, die in der Was-wäre-wenn-Rechnung abgewählt sind
const line = (k, v, strong) => h('div', { className: 'between row' + (strong ? ' strong' : '') }, h('span', null, k), h('span', { className: 'num' }, v));
const monthName = (d) => `${M.MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
function duration(from, to) {
  let n = (to.slice(0, 4) - from.slice(0, 4)) * 12 + (to.slice(5, 7) - from.slice(5, 7)) - (to.slice(8) < from.slice(8) ? 1 : 0);
  n = Math.max(0, n);
  const y = Math.floor(n / 12), m = n % 12;
  return [y && `${y} ${y === 1 ? 'Jahr' : 'Jahren'}`, (m || !y) && `${m} ${m === 1 ? 'Monat' : 'Monaten'}`].filter(Boolean).join(' und ');
}
const savers = () => state.positions.filter((p) => p.type === 'bausparer');
const chosen = (d, today) => savers().filter((p) => !leftOut.has(p.id)).map((p) => P.contribution(p, d, today));
function fixedSummary(p, d) {
  const o = P.loanOutlook(p, d, p.loan.extra);
  if (o.error) return null;
  const c = P.coverage(o.atEnd, chosen(p.loan.fixedUntil, d));
  return h('button', { type: 'button', className: 'card tap', onclick: () => (location.hash = '#/positionen/' + p.id) }, h('h2', null, `Zinsbindung: ${p.name}`), h('p', { className: 'muted' }, `Endet in ${duration(d, p.loan.fixedUntil)}, am ${M.fmtDate(p.loan.fixedUntil)}`),
    line('Restschuld dann', eur(o.atEnd)), savers().length > 0 && line('Durch Bausparer gedeckt', eur(c.usedSaved + c.usedLoan)), line('Noch zu finanzieren', eur(c.open), true));
}
function loanCards(p, d) {
  if (!p.loan) return h('div', { className: 'card' }, h('h2', null, 'Kredit berechnen'), h('p', { className: 'muted' }, 'Mit Zins, Rate und Zinsbindung berechnet die App deine Restschuld automatisch und zeigt, was am Ende der Zinsbindung offen ist.'), btn('Kreditdaten eintragen', () => editLoan(p), 'primary'));
  const l = p.loan, o = P.loanOutlook(p, d, l.extra), edit = btn('Kreditdaten ändern', () => editLoan(p));
  if (o.error) return h('div', { className: 'card' }, h('h2', null, 'Kredit berechnen'), h('p', { className: 'error' }, o.error), edit);
  const exit = P.earliestExit(l), over = l.fixedUntil <= d, plain = l.extra ? P.loanOutlook(p, d, 0) : null;
  forecast = o.points;
  const first = h('div', { className: 'card' }, h('h2', null, over ? 'Zinsbindung abgelaufen' : 'Ende der Zinsbindung'),
    over ? h('p', { className: 'notice' }, 'Trage den neuen Zins und das neue Ende der Zinsbindung ein.') : [h('p', { className: 'muted' }, `Am ${M.fmtDate(l.fixedUntil)}, in ${duration(d, l.fixedUntil)}`),
      line('Restschuld dann', eur(o.atEnd), true), line('Zinsen bis dahin', eur(o.interest)),
      plain && [line('Geplante Sondertilgungen bis dahin', eur(o.paidExtra)), line('Ersparte Zinsen dadurch', eur(plain.interest - o.interest))],
      o.points.length > 2 && h('div', { id: 'prognose' }),
      h('details', null, h('summary', null, 'Tilgungsplan nach Jahren'), h('table', null, h('thead', null, h('tr', null, ['Jahr', 'Zinsen', 'Tilgung', 'Restschuld'].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', null, o.years.map((y) => h('tr', null, h('td', null, y.year), [y.interest, y.repaid, y.rest].map((c) => h('td', null, eur(c)))))))) ],
    h('hr'), line('Sollzins', M.fmtPercent(l.rate) + ' %'), line('Monatsrate', eur2(l.payment)),
    l.extra > 0 && line('Geplante Sondertilgung', eur(l.extra) + ' im Jahr'),
    l.extra > 0 && l.extraMax !== undefined && l.extra > l.extraMax && h('p', { className: 'error' }, `Dein Vertrag erlaubt laut Eingabe nur ${eur(l.extraMax)} im Jahr.`),
    o.free && line('Schuldenfrei bei gleichem Zins', monthName(o.free)),
    exit && exit < l.fixedUntil && h('p', { className: 'muted' }, `Früher raus: Zehn Jahre nach der Vollauszahlung kannst du mit sechs Monaten Frist ohne Vorfälligkeitsentschädigung kündigen (§ 489 BGB), rechnerisch zum ${M.fmtDate(exit > d ? exit : d)}.`),
    h('div', { className: 'row2 gaptop' }, btn('Sondertilgung erfassen', () => addExtra(p)), edit));
  return over ? first : [first, followUp(p, o, d)];
}
function followUp(p, o, d) {
  const end = p.loan.fixedUntil, all = savers(), c = P.coverage(o.atEnd, chosen(end, d)), n = years * 12;
  const term = select({ 10: '10 Jahren', 15: '15 Jahren', 20: '20 Jahren', 25: '25 Jahren' }, String(years));
  term.addEventListener('change', () => { years = Number(term.value); render(); });
  return [h('div', { className: 'card' }, h('h2', null, 'Bausparer zur Ablösung'),
    all.length ? [h('p', { className: 'muted' }, 'Wähle aus, welche du einplanen möchtest.'), all.map((b) => {
      const x = P.contribution(b, end, d), box = h('input', { type: 'checkbox', checked: !leftOut.has(b.id), onchange: () => { if (box.checked) leftOut.delete(b.id); else leftOut.add(b.id); render(); } });
      return h('label', { className: 'check saver' }, box, h('span', { className: 'grow' }, h('span', { className: 'between' }, h('span', null, b.name), h('span', { className: 'num' }, eur(x.total))),
        h('small', null, x.ready ? `Rechtzeitig zuteilungsreif (${monthName(x.allot.date)}): ${eur(x.saved)} Guthaben, ${eur(x.loan)} Darlehen` : x.allot.missing.length ? `Nur Guthaben gerechnet, es fehlt: ${x.allot.missing.join(', ')}` : x.allot.date ? `Zu spät: voraussichtlich erst ${monthName(x.allot.date)}. Nur Guthaben gerechnet.` : 'Nur Guthaben gerechnet.')));
    }), h('hr'), line('Restschuld', eur(o.atEnd)), line('Aus Guthaben', '− ' + eur(c.usedSaved)), line('Aus Bauspardarlehen', '− ' + eur(c.usedLoan)), line('Noch zu finanzieren', eur(c.open), true),
    state.positions.filter((q) => q.loan).length > 1 && h('p', { className: 'muted' }, 'Achtung: Du hast mehrere Kredite. Plane jeden Bausparer nur einmal ein.')] : h('p', { className: 'muted' }, 'Noch keine Bausparer angelegt.')),
  h('div', { className: 'card' }, h('h2', null, 'Neue Monatsrate danach'), field('Schuldenfrei nach weiteren', term),
    h('table', null, h('thead', null, h('tr', null, ['Neuer Zins', 'Ohne Bausparer', all.length > 0 && 'Mit Bausparern'].filter(Boolean).map((x) => h('th', { scope: 'col' }, x)))), h('tbody', null, [2000, 3000, 4000, 5000, 6000].map((z) => h('tr', null, h('td', null, M.fmtPercent(z) + ' %'), h('td', null, eur(P.annuity(o.atEnd, z, n))), all.length > 0 && h('td', null, c.payment === null ? 'Rate fehlt' : eur((c.open ? P.annuity(c.open, z, n) : 0) + c.payment)))))),
    h('p', { className: 'muted small gaptop' }, `Zum Vergleich: Heute zahlst du ${eur(p.loan.payment)}.${all.length ? ' Mit Bausparern zahlst du die Bausparraten zusätzlich zur Rate für den Rest, meist aber kürzer. Dafür ist ihr Guthaben dann verbraucht.' : ''}${c.payment === null ? ' Trage beim Bausparer die Rate des Darlehens ein.' : ''}`),
    h('p', { className: 'muted small' }, 'Modellrechnung, kein Angebot einer Bank.'))];
}
function allotCard(p, d) {
  const a = P.allotment(p, d), b = p.bau ?? {};
  return h('div', { className: 'card' }, h('h2', null, 'Zuteilung'),
    a.date ? [h('p', { className: 'big' }, a.date <= d ? 'Jetzt zuteilungsreif' : monthName(a.date)), h('p', { className: 'muted' }, a.source === 'kasse' ? 'Nach Angabe der Bausparkasse.' : 'Grobe Schätzung. Verbindlich ist nur die Auskunft der Bausparkasse, und bis zur Auszahlung vergehen oft noch einige Monate.')] : h('p', { className: 'muted' }, a.reason ?? 'Trage die Daten aus deinem letzten Kontoauszug ein, dann schätzt die App den Zeitpunkt.'),
    a.date && a.missing.length > 0 && h('p', { className: 'notice' }, `Noch unvollständig, es fehlt: ${a.missing.join(', ')}.`),
    b.saving > 0 ? line('Sparrate', eur2(b.saving)) : h('p', { className: 'muted' }, 'Keine Sparrate erfasst. Lege sie unten als Zahlung an, dann rechnet die App das Guthaben weiter.'),
    b.loanPayment > 0 && line('Rate im Darlehen', eur2(b.loanPayment)),
    h('div', { className: 'row2 gaptop' }, btn('Angaben zur Zuteilung', () => editAllot(p), a.date ? '' : 'primary')));
}
function valueList(p) {
  const all = p.values.toReversed(), list = (xs) => h('ul', { className: 'list' }, xs.map((x) => h('li', null, h('button', { type: 'button', className: 'item', 'aria-label': `${M.fmtDate(x.date)}, ${eur2(x.cents)}, bearbeiten`, onclick: () => (derived(p, x.date) ? toast('Das ist die Summe der Einzelwerte. Ändere sie dort.') : editValue(p, x)) }, h('span', { className: 'grow' }, M.fmtDate(x.date)), h('span', { className: 'num' }, eur2(x.cents)), icon('weiter')))));
  return [list(all.slice(0, 4)), all.length > 4 && h('details', null, h('summary', null, `${all.length - 4} ältere Werte`), list(all.slice(4)))];
}
const derived = (p, date) => !!p.holdings?.some((x) => x.values[0].date <= date);
const share = (c, all) => (all ? ((c / all) * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %' : '');
function holdingsCard(p, total, d) {
  const xs = (p.holdings ?? []).map((x) => ({ x, v: M.valueAt(x, d) ?? 0 })).sort((a, b) => b.v - a.v);
  return h('div', { className: 'card' }, h('h2', null, 'Einzelwerte'),
    xs.length ? h('ul', { className: 'list' }, xs.map(({ x, v }) => {
      const gain = x.cost ? v - x.cost : null;
      return h('li', null, h('button', { type: 'button', className: 'item', onclick: () => editHolding(p, x) }, h('span', { className: 'grow' }, x.name,
        h('small', null, [M.HOLDING_KINDS[x.kind].replace('ETFs', 'ETF').replace('Aktien', 'Aktie'), !state.settings.hide && x.shares !== undefined && M.fmtShares(x.shares) + ' Stück', share(v, total)].filter(Boolean).join(' · ')),
        gain !== null && v > 0 && h('small', null, `${gain >= 0 ? '▲ +' : '▼ −'}${eur(Math.abs(gain))} (${gain >= 0 ? '+' : '−'}${share(Math.abs(gain), x.cost)}) seit Kauf`)), h('span', { className: 'num' }, eur(v)), icon('weiter')));
    })) : h('p', { className: 'muted' }, 'Trage deine ETFs und Aktien einzeln ein. Der Depotwert ist dann automatisch ihre Summe.'),
    btn('Einzelwert hinzufügen', () => editHolding(p)));
}
let holdingFilter = 'alle';
function einzelwerte() {
  const all = M.allHoldings(state, M.today()), kinds = Object.keys(M.HOLDING_KINDS).filter((k) => all.some((x) => x.kind === k));
  if (!kinds.includes(holdingFilter)) holdingFilter = 'alle';
  const xs = all.filter((x) => holdingFilter === 'alle' || x.kind === holdingFilter), sum = xs.reduce((s, x) => s + x.cents, 0), max = Math.max(1, ...xs.map((x) => x.cents));
  return [btn('‹ Alle Positionen', () => (location.hash = '#/positionen'), 'link'), head('ETFs und Aktien'),
    h('section', { className: 'top' }, h('div', { className: 'lbl' }, holdingFilter === 'alle' ? 'Alle Depots zusammen' : M.HOLDING_KINDS[holdingFilter]), h('div', { className: 'hero' }, eur(sum)), h('div', { className: 'delta' }, xs.length === 1 ? '1 Wert' : `${xs.length} verschiedene Werte`)),
    h('div', { className: 'card' }, kinds.length > 1 && h('div', { className: 'chips wrap', role: 'group', 'aria-label': 'Filter' }, ['alle', ...kinds].map((k) => h('button', { type: 'button', 'aria-pressed': String(holdingFilter === k), onclick: () => { holdingFilter = k; render(); } }, k === 'alle' ? 'Alle' : M.HOLDING_KINDS[k]))),
      xs.map((x) => { const f = h('span', { className: 'fill' }); f.style.width = (x.cents / max) * 100 + '%'; return h('div', { className: 'hold' }, h('div', { className: 'between' }, h('span', null, x.name), h('span', { className: 'num' }, eur(x.cents))), f, h('small', null, `${share(x.cents, sum)} · ${x.parts.map((q) => (x.parts.length > 1 ? `${q.depot}: ${eur(q.cents)}` : q.depot)).join(', ')}`)); }),
      !xs.length && h('p', { className: 'muted' }, 'Noch keine Einzelwerte erfasst.')),
    h('p', { className: 'muted' }, 'Gleiche Werte aus mehreren Depots werden zusammengefasst, wenn ISIN oder WKN übereinstimmt.')];
}
function bauInfo(b, v) {
  const row = (k, x) => x && h('div', { className: 'between' }, h('span', { className: 'muted' }, k), h('span', null, x));
  const pct = b.summe ? Math.floor((v / b.summe) * 100) : 0, fill = h('span', { className: 'fill' });
  fill.style.width = Math.min(100, pct) + '%';
  return h('div', { className: 'bau' }, b.summe && [h('div', { className: 'meter', role: 'img', 'aria-label': `${pct} Prozent der Bausparsumme angespart` }, fill), h('p', { className: 'muted' }, `${pct} % der Bausparsumme angespart`)],
    row('Tarif', b.tarif), row('Tarifgruppe', b.gruppe), row('Bausparsumme', b.summe && eur(b.summe)),
    row('Guthabenzins', b.guthabenzins !== undefined && M.fmtPercent(b.guthabenzins) + ' %'), row('Darlehenszins', b.darlehenszins !== undefined && M.fmtPercent(b.darlehenszins) + ' %'));
}
function flowList(flows, withPos) {
  return flows.length ? h('ul', { className: 'list' }, flows.map((f) => h('li', null, h('button', { type: 'button', className: 'item', onclick: () => editFlow(f) }, h('span', { className: 'grow' }, f.name, h('small', null, `${withPos ? (f.positionId ? state.positions.find((p) => p.id === f.positionId).name + ' · ' : '') : ''}${f.months > 1 && !M.EXTRA.includes(f.kind) ? eur2(f.cents) + ' ' : ''}${f.months ? M.INTERVALS[f.months] : 'einmalig am ' + M.fmtDate(f.date)}${f.month ? ', meist im ' + M.MONTHS[f.month - 1] : ''}`)), h('span', { className: 'num' }, eur2(M.EXTRA.includes(f.kind) ? f.cents : Math.round(M.monthly(f)))), icon('weiter'))))) : h('p', { className: 'muted' }, 'Keine Zahlungen erfasst.');
}
function kosten() {
  const sum = (...kinds) => M.flowSum(state.flows.filter((f) => kinds.includes(f.kind)));
  const income = sum('einkommen'), rest = M.flowRest(state.flows), extra = M.yearly(state.flows.filter((f) => M.EXTRA.includes(f.kind)));
  const fig = (label, c) => h('div', null, h('span', null, label), h('strong', null, eur(c)));
  return [head('Zahlungen'),
    h('section', { className: 'top' }, h('div', { className: 'lbl' }, income ? 'Bleibt pro Monat übrig' : 'Ausgaben und Sparen pro Monat'), h('div', { className: 'hero' }, eur(income ? rest : -rest)),
      h('div', { className: 'delta' }, income ? (extra ? `Dazu Boni und Sonstiges: ${eur(extra)} im Jahr` : 'Einkommen minus alle hier erfassten Zahlungen') : 'Trage dein Einkommen ein, um zu sehen, was übrig bleibt.'),
      h('div', { className: 'figs' }, fig('Einkommen', income), fig('Ausgaben', sum('kosten', 'rate')), fig('Sparen', sum('sparen')))),
    h('div', { className: 'row2 gap' }, btn('+ Einnahme', () => editFlow(null, null, 'einkommen'), 'primary'), btn('+ Ausgabe', () => editFlow(null, null, 'kosten'))),
    h('p', { className: 'muted' }, state.flows.length ? 'Tippe auf einen Eintrag, um ihn zu ändern oder zu löschen. Regelmäßige Beträge sind auf den Monat umgerechnet.' : 'Noch keine Zahlungen erfasst.'),
    Object.entries(M.KINDS).map(([k, title]) => { const fs = state.flows.filter((f) => f.kind === k); return fs.length > 0 && h('div', { className: 'card' }, h('h2', null, title), M.EXTRA.includes(k) && h('p', { className: 'muted' }, 'Zählt nicht zum monatlichen Rest. Einmaliges zählt zwölf Monate lang zur Jahressumme.'), flowList(fs, true), h('div', { className: 'sum' }, h('span', null, M.EXTRA.includes(k) ? 'Pro Jahr' : 'Pro Monat'), h('span', { className: 'num' }, eur2(M.EXTRA.includes(k) ? M.yearly(fs) : M.flowSum(fs))))); })].flat();
}
function mehr() {
  const plain = (what, fn) => dialog(`${what}-Export`, [h('p', { className: 'notice' }, 'Diese Datei ist nicht verschlüsselt. Jeder, der sie öffnet, sieht deine Daten.')], 'Trotzdem exportieren', fn);
  const s = state.settings, theme = select(M.THEMES, s.theme), wait = select(M.LOCK_MINUTES, String(s.lock));
  theme.addEventListener('change', () => setting({ theme: theme.value }));
  wait.addEventListener('change', () => setting({ lock: Number(wait.value) }));
  return [head('Mehr'),
    !demo && state.sample && h('div', { className: 'card' }, h('h2', null, 'Beispieldaten'), h('p', { className: 'muted' }, 'Entfernt alle Positionen und Zahlungen, auch selbst ergänzte. Danach startest du leer.'), btn('Beispieldaten entfernen', () => dialog('Beispieldaten entfernen?', [h('p', null, 'Alle aktuellen Einträge werden gelöscht. Dein Passwort bleibt gleich.')], 'Entfernen', () => mutate((s) => Object.assign(s, M.emptyState())), true))),
    !demo && h('div', { className: 'card' }, h('h2', null, 'Backup'), h('p', { className: 'muted' }, state.lastBackup ? `Zuletzt am ${M.fmtDate(state.lastBackup)}${state.changed ? ', seitdem geändert' : ', aktuell'}.` : 'Noch kein Backup erstellt.'), h('div', { className: 'stack' }, btn('Verschlüsseltes Backup erstellen', backup, 'primary'), btn('Backup prüfen', checkBackup), btn('Backup wiederherstellen', () => restore(true)))),
    h('div', { className: 'card' }, h('h2', null, 'Darstellung'), field('Farben', theme)),
    h('div', { className: 'card' }, h('h2', null, 'Export'), h('div', { className: 'stack' },
      btn('Als CSV (Excel)', () => plain('CSV', () => download(`finanztool-${M.today()}.csv`, M.toCsv(state), 'text/csv'))),
      btn('Als JSON', () => plain('JSON', () => download(`finanztool-klartext-${M.today()}.json`, JSON.stringify(state, null, 2), 'application/json'))))),
    !demo && h('div', { className: 'card' }, h('h2', null, 'Sicherheit'), field('Automatisch sperren nach', wait), h('div', { className: 'stack' }, btn('Jetzt sperren', lock), bio ? btn('Fingerabdruck ausschalten', () => disableBio().then(() => { render(); toast('Fingerabdruck ausgeschaltet. Den Passkey „Finanztool“ kannst du im Passwortmanager löschen.'); }, (e) => toast(e.message))) : bioOk && btn('Fingerabdruck einrichten', enableBio), btn('Passwort ändern', changePassword), btn('Alle Daten löschen', wipeDialog, 'danger'))),
    h('p', { className: 'muted' }, 'Version 0.6.0. Alle Prognosen sind Modellrechnungen und ersetzen keine Beratung.')];
}

// ---------- Eingabemasken ----------
/** Monatsroutine: alle Werte auf einmal, leere Felder bleiben unverändert. */
function quickUpdate(onlyId) {
  const date = dateInput(), items = state.positions.filter((p) => !onlyId || p.id === onlyId).flatMap((p) => (p.holdings ? p.holdings.map((x) => ({ p, x })) : [{ p }]))
    .filter(({ x }) => !x || (M.valueAt(x, M.today()) ?? 1) > 0); // verkaufte Einzelwerte nicht mehr abfragen
  const rows = items.map(({ p, x }) => ({ p, x, name: x ? `${x.name} (${p.name})` : p.name, input: h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', placeholder: state.settings.hide ? '••••' : 'bisher ' + M.amountInput(M.valueAt(x ?? p, M.today()) ?? 0) }) }));
  dialog('Werte aktualisieren', [h('p', { className: 'muted' }, 'Trage nur ein, was sich geändert hat. Leere Felder bleiben, wie sie sind.'), field('Stand vom', date), rows.map(({ name, input }) => field(`${name} in €`, input))], 'Speichern', async () => {
    const d = readDate(date), neu = [];
    for (const { p, x, name, input } of rows) {
      if (!input.value.trim()) continue;
      const cents = M.parseAmount(input.value);
      if (cents === null) { input.focus(); throw new Error(`${name}: Bitte einen Betrag wie 1.250,50 eingeben.`); }
      neu.push([p.id, x?.id, cents]);
    }
    if (!neu.length) throw new Error('Du hast noch keinen Wert eingetragen.');
    await mutate((s) => { for (const [id, xid, c] of neu) { const q = s.positions.find((y) => y.id === id); M.setValue(xid ? q.holdings.find((y) => y.id === xid) : q, d, c); M.deriveDepot(q); } });
    toast(neu.length === 1 ? '1 Wert aktualisiert.' : `${neu.length} Werte aktualisiert.`);
  });
}
function editHolding(p, x) {
  const name = h('input', { type: 'text', maxLength: 80, autocomplete: 'off', value: x?.name ?? '' }), val = amount(), date = dateInput();
  const kind = select({ etf: 'ETF', aktie: 'Aktie', sonst: 'Sonstiges (Fonds, Anleihe, Krypto)', bar: 'Guthaben im Depot' }, x?.kind ?? 'etf');
  const code = h('input', { type: 'text', maxLength: 12, autocomplete: 'off', autocapitalize: 'characters', value: x?.code ?? '' });
  const shares = h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: x?.shares === undefined ? '' : M.fmtShares(x.shares), placeholder: 'z. B. 12,5' }), cost = amount(x?.cost);
  if (x && !state.settings.hide) val.placeholder = 'bisher ' + M.amountInput(M.valueAt(x, M.today()) ?? 0);
  const kids = [!x && !p.holdings && p.values.length > 0 && h('p', { className: 'notice' }, 'Ab jetzt ist der Depotwert die Summe der Einzelwerte. Er stimmt erst, wenn du alle eingetragen hast.'),
    field('Name', name), field('Art', kind), field(x ? 'Neuer Wert in €' : 'Aktueller Gesamtwert in €', val, x ? 'Leer lassen, wenn er gleich bleibt. Nach einem Verkauf 0 eintragen.' : 'Der Wert aller Anteile zusammen, nicht der Kurs.'), field('Stand vom', date),
    h('details', { open: !!(x?.code || x?.shares !== undefined || x?.cost !== undefined) }, h('summary', null, 'Freiwillig: ISIN, Stück, Kaufwert'), field('ISIN oder WKN', code, 'Nur nötig, um gleiche Werte aus beiden Depots zusammenzufassen.'), field('Stückzahl', shares), field('Kaufwert gesamt in €', cost, 'Damit siehst du Gewinn oder Verlust.'))];
  if (x) kids.push(btn('Einzelwert löschen', () => dialog(`„${x.name}“ löschen?`, [h('p', null, 'Er verschwindet auch aus dem bisherigen Verlauf. Nach einem Verkauf trage besser den Wert 0 ein.')], 'Löschen', async () => {
    await mutate((s) => { const q = s.positions.find((y) => y.id === p.id); q.holdings = q.holdings.filter((y) => y.id !== x.id); if (q.holdings.length) M.deriveDepot(q); else delete q.holdings; });
    document.querySelectorAll('dialog').forEach((d) => d.close());
  }, true), 'link danger'));
  dialog(x ? 'Einzelwert bearbeiten' : 'Einzelwert hinzufügen', kids, 'Speichern', async () => {
    const data = { name: readName(name), kind: kind.value, code: code.value.replace(/\s/g, '').toUpperCase(), shares: M.parseShares(shares.value), cost: cost.value.trim() ? readAmount(cost) : undefined };
    if (data.code && !/^([A-Z]{2}[A-Z0-9]{9}[0-9]|[A-Z0-9]{6})$/.test(data.code)) throw new Error('Eine ISIN hat 12 Zeichen, eine WKN 6. Du kannst das Feld auch leer lassen.');
    if (data.shares === null) throw new Error('Bitte eine Stückzahl wie 12,5 eingeben.');
    const neu = x && !val.value.trim() ? null : { date: readDate(date), cents: readAmount(val) };
    await mutate((s) => {
      const q = s.positions.find((y) => y.id === p.id), old = x && q.holdings.find((y) => y.id === x.id);
      const t = old ?? { id: M.newId(), values: [] };
      Object.assign(t, data);
      if (neu) M.setValue(t, neu.date, neu.cents);
      if (!old) (q.holdings ??= []).push(t);
      M.deriveDepot(q);
    });
  });
}
function editPosition(p, startType = 'wohnung') {
  const type = select(Object.fromEntries(Object.entries(M.TYPES).map(([k, t]) => [k, t.label])), p?.type ?? startType);
  const name = h('input', { type: 'text', maxLength: 60, autocomplete: 'off', value: p?.name ?? '' });
  const liquid = h('input', { type: 'checkbox', checked: p?.liquid ?? M.TYPES[type.value].liquid });
  const category = h('input', { type: 'text', maxLength: 40, autocomplete: 'off', value: p?.category ?? '', placeholder: 'z. B. Gold, Auto, Privatdarlehen' });
  const note = h('input', { type: 'text', maxLength: 300, autocomplete: 'off', value: p?.note ?? '' });
  const link = select({ '': 'Keine Verknüpfung', ...Object.fromEntries(state.positions.filter((x) => M.sideOf(x) === 'asset' && x.id !== p?.id).map((x) => [x.id, x.name])) }, p?.linkedTo ?? '');
  const val = amount(), date = dateInput();
  const liquidRow = check('Frei verfügbar (könnte ich kurzfristig nutzen)', liquid), linkRow = field('Finanziert', link);
  const text = (v, ph) => h('input', { type: 'text', maxLength: 60, autocomplete: 'off', value: v ?? '', placeholder: ph });
  const pct = (v) => h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: v === undefined ? '' : M.fmtPercent(v), placeholder: 'z. B. 1,25' });
  const b = p?.bau ?? {}, tarif = text(b.tarif, 'Name laut Vertrag'), gruppe = text(b.gruppe, 'z. B. Standard, Schnell, Langzeit'), summe = amount(b.summe), gz = pct(b.guthabenzins), dz = pct(b.darlehenszins);
  const bauRow = h('fieldset', null, h('legend', null, 'Bausparvertrag (alles freiwillig)'), field('Tarif', tarif), field('Tarifgruppe oder Variante', gruppe), field('Bausparsumme in €', summe), field('Guthabenzins in %', gz), field('Darlehenszins in %', dz, 'Der gebundene Sollzins laut Vertrag.'));
  const readBau = () => {
    if (type.value !== 'bausparer') return undefined;
    const z = (i, n) => { const v = M.parsePercent(i.value); if (v === null) throw new Error(`${n}: Bitte einen Prozentwert wie 1,25 eingeben.`); return v; };
    const s = summe.value.trim() ? readAmount(summe) : undefined;
    if (s === 0) throw new Error('Die Bausparsumme muss größer als 0 sein.');
    const r = { ...p?.bau, tarif: tarif.value.trim(), gruppe: gruppe.value.trim(), summe: s, guthabenzins: z(gz, 'Guthabenzins'), darlehenszins: z(dz, 'Darlehenszins') };
    return Object.values(r).some((x) => x !== undefined && x !== '') ? r : undefined;
  };
  const sync = () => { const debt = M.TYPES[type.value].side === 'debt'; liquidRow.hidden = debt; linkRow.hidden = !debt; bauRow.hidden = type.value !== 'bausparer'; };
  type.addEventListener('change', () => { liquid.checked = M.TYPES[type.value].liquid; sync(); });
  sync();
  // Vermögen kann beim Bearbeiten nicht zur Schuld werden (und umgekehrt): Das würde den ganzen Verlauf umdrehen.
  if (p) for (const o of type.options) o.disabled = M.TYPES[o.value].side !== M.sideOf(p) || (!!p.holdings && o.value !== 'etf');
  const kids = [field('Art', type), field('Name', name), liquidRow, linkRow];
  if (!p) kids.push(field('Aktueller Wert oder Restschuld in €', val), field('Stand vom', date));
  kids.push(bauRow);
  kids.push(h('details', { open: !!(p?.category || p?.note) }, h('summary', null, 'Eigene Kategorie und Notiz'), field('Eigene Kategorie', category, 'Ersetzt die Bezeichnung der Art.'), field('Notiz', note)));
  if (p) kids.push(btn('Position löschen', () => dialog(`„${p.name}“ löschen?`, [h('p', null, 'Auch alle Werte und Zahlungen dieser Position werden gelöscht. Bei einem Verkauf trage besser den Wert 0 ein, dann bleibt der Verlauf erhalten.')], 'Löschen', async () => { await mutate((s) => M.removePosition(s, p.id)); location.hash = '#/positionen'; document.querySelectorAll('dialog').forEach((d) => d.close()); }, true), 'link danger'));
  dialog(p ? 'Position bearbeiten' : 'Position hinzufügen', kids, 'Speichern', async () => {
    const debt = M.TYPES[type.value].side === 'debt';
    const base = { type: type.value, name: readName(name), category: category.value.trim(), note: note.value.trim(), bau: readBau(), loan: type.value === 'kredit' ? p?.loan : undefined, liquid: !debt && liquid.checked, linkedTo: debt && link.value ? link.value : null };
    const first = p ? null : { date: readDate(date), cents: readAmount(val) };
    await mutate((s) => { if (p) Object.assign(s.positions.find((x) => x.id === p.id), base); else s.positions.push({ id: M.newId(), ...base, values: [first] }); });
  });
}
function editValue(p, old) {
  const val = amount(old?.cents), date = dateInput(old?.date);
  const kids = [field(M.sideOf(p) === 'debt' ? 'Restschuld in €' : 'Wert in €', val), field('Stand vom', date, 'Ein vorhandener Wert an diesem Tag wird ersetzt.')];
  if (old) kids.push(btn('Diesen Wert löschen', async (e) => { const d = e.target.closest('dialog'); try { await mutate((s) => { const q = s.positions.find((x) => x.id === p.id); q.values = q.values.filter((v) => v.date !== old.date); }); d.close(); } catch (x) { toast(x.message); } }, 'link danger'));
  dialog(old ? 'Wert bearbeiten' : `Neuer Wert: ${p.name}`, kids, 'Speichern', async () => {
    const d = readDate(date), c = readAmount(val);
    await mutate((s) => { const q = s.positions.find((x) => x.id === p.id); if (old) q.values = q.values.filter((v) => v.date !== old.date); M.setValue(q, d, c); });
  });
}
const optional = (input, read) => (input.value.trim() ? read(input) : undefined);
const readFree = (input) => { if (!M.isDate(input.value)) throw new Error('Bitte ein gültiges Datum wählen.'); return input.value; };
const pctInput = (v) => h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: v === undefined ? '' : M.fmtPercent(v), placeholder: 'z. B. 1,25' });
const readPct = (label) => (i) => { const v = M.parsePercent(i.value); if (v === null || v === undefined) throw new Error(`${label}: Bitte einen Prozentwert wie 1,25 eingeben.`); return v; };
function editLoan(p) {
  const l = p.loan ?? {}, flows = state.flows.filter((f) => f.positionId === p.id && f.kind === 'rate'), simple = flows.length === 0 || (flows.length === 1 && flows[0].months === 1);
  const rate = pctInput(l.rate), pay = amount(flows.length ? M.flowSum(flows) : undefined), end = freeDate(l.fixedUntil), out = freeDate(l.disbursed), extra = amount(l.extra), max = amount(l.extraMax);
  pay.disabled = !simple;
  dialog('Kreditdaten', [field('Sollzins in %', rate, 'Der gebundene Sollzins, nicht der Effektivzins.'), field('Monatsrate in €', pay, simple ? 'Zins und Tilgung zusammen. Steht auch unter „Zahlungen“.' : 'Summe deiner erfassten Kreditraten. Ändere sie unter „Zahlungen“.'), field('Ende der Zinsbindung', end),
    p.loan && h('p', { className: 'muted' }, 'Hat sich Zins oder Rate gerade erst geändert? Trage vorher die aktuelle Restschuld als neuen Wert ein, damit die Vergangenheit stimmt.'),
    h('details', { open: !!(l.disbursed || l.extra !== undefined || l.extraMax !== undefined) }, h('summary', null, 'Freiwillig: Sondertilgung und Auszahlung'), field('Geplante Sondertilgung pro Jahr in €', extra, 'Wird für die Prognose jeweils im Dezember gerechnet.'), field('Erlaubte Sondertilgung pro Jahr in €', max), field('Datum der Vollauszahlung', out, 'Für dein Kündigungsrecht nach zehn Jahren.'))], 'Speichern', async () => {
    const loan = { rate: readPct('Sollzins')(rate), payment: 0, fixedUntil: readFree(end), disbursed: optional(out, readFree), extra: optional(extra, readAmount), extraMax: optional(max, readAmount) };
    const c = simple ? readAmount(pay) : 0;
    if (simple && !c) throw new Error('Die Monatsrate muss größer als 0 sein.');
    const bal = M.valueAt(p, M.today()) ?? 0, total = simple ? c : M.flowSum(flows);
    if (bal && total <= M.loanMonth(bal, loan.rate)) throw new Error('Die Rate deckt nicht einmal die Zinsen. Bitte Rate und Zins prüfen.');
    await mutate((s) => {
      s.positions.find((x) => x.id === p.id).loan = loan;
      if (!simple) return;
      const f = s.flows.find((x) => x.positionId === p.id && x.kind === 'rate');
      if (f) f.cents = c; else s.flows.push({ id: M.newId(), positionId: p.id, name: 'Kreditrate', kind: 'rate', cents: c, months: 1 });
    });
  });
}
function addExtra(p) {
  const val = amount(), date = dateInput();
  dialog('Sondertilgung erfassen', [h('p', { className: 'muted' }, 'Die Restschuld sinkt an diesem Tag um den Betrag.'), field('Betrag in €', val), field('Gezahlt am', date)], 'Speichern', async () => {
    const d = readDate(date), c = readAmount(val), last = p.values.at(-1);
    if (!c) throw new Error('Der Betrag muss größer als 0 sein.');
    if (!last || d < last.date) throw new Error(`Das Datum muss nach deiner letzten Eingabe${last ? ' vom ' + M.fmtDate(last.date) : ''} liegen.`);
    const bal = M.valueAt(p, d);
    if (c > bal) throw new Error(`So hoch ist die Restschuld nicht mehr (${M.eur2(bal)}).`);
    await mutate((s) => M.setValue(s.positions.find((x) => x.id === p.id), d, bal - c));
    toast('Sondertilgung erfasst.');
  });
}
function editAllot(p) {
  const b = p.bau ?? {}, num = (v) => h('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: v === undefined ? '' : M.fmtShares(v) });
  const summe = amount(b.summe), min = pctInput(b.minPct), goal = num(b.bzGoal), bz = num(b.bz), prev = num(b.bzPrev), bzDate = freeDate(b.bzDate), when = freeDate(b.zuteilung), pay = amount(b.loanPayment);
  min.placeholder = 'oft 40 oder 50';
  const readNum = (i) => { const v = M.parseShares(i.value); if (v === null) throw new Error('Bewertungszahl: Bitte eine Zahl wie 1.234,5 eingeben.'); return v; };
  dialog('Angaben zur Zuteilung', [h('p', { className: 'muted' }, 'Alles freiwillig. Am genauesten ist das Datum deiner Bausparkasse, frag dort einfach nach.'), field('Bausparsumme in €', summe), field('Rate im Darlehen pro Monat in €', pay, 'Zins und Tilgung laut Vertrag, nach der Zuteilung.'), field('Zuteilung laut Bausparkasse', when),
    h('details', { open: b.minPct !== undefined || b.bz !== undefined }, h('summary', null, 'Oder selbst schätzen lassen'), field('Mindestguthaben in % der Bausparsumme', min), field('Nötige Bewertungszahl', goal), field('Bewertungszahl im letzten Auszug', bz), field('Datum dieses Auszugs', bzDate), field('Bewertungszahl ein Jahr davor', prev))], 'Speichern', async () => {
    const data = { summe: optional(summe, readAmount), minPct: optional(min, readPct('Mindestguthaben')), bzGoal: optional(goal, readNum), bz: optional(bz, readNum), bzPrev: optional(prev, readNum), bzDate: optional(bzDate, readFree), zuteilung: optional(when, readFree), loanPayment: optional(pay, readAmount) };
    if (data.summe === 0) throw new Error('Die Bausparsumme muss größer als 0 sein.');
    if (data.bz !== undefined && !data.bzDate) throw new Error('Bitte auch das Datum des Auszugs eintragen.');
    await mutate((s) => { const q = s.positions.find((x) => x.id === p.id); q.bau = { tarif: '', gruppe: '', ...q.bau, ...data }; });
  });
}
function editFlow(f, positionId = null, startKind) {
  const pos = select({ '': 'Keiner Position (allgemein)', ...Object.fromEntries(state.positions.map((p) => [p.id, p.name])) }, f?.positionId ?? positionId ?? '');
  const suggest = () => ({ kredit: 'rate', etf: 'sparen', bausparer: 'sparen', konto: 'sparen' }[state.positions.find((p) => p.id === pos.value)?.type] ?? 'kosten');
  const name = h('input', { type: 'text', maxLength: 60, autocomplete: 'off', value: f?.name ?? '' }), kind = select(M.KINDS, f?.kind ?? startKind ?? suggest());
  const val = amount(f?.cents), months = select(M.INTERVALS, String(f?.months ?? 1)), date = dateInput(f?.date);
  const month = select({ '': 'Keine Angabe', ...Object.fromEntries(M.MONTHS.map((m, i) => [i + 1, m])) }, String(f?.month ?? ''));
  const monthRow = field('Kommt meist im', month), dateRow = field('Erhalten am', date, 'Ins Vermögen kommt das Geld, sobald du den Kontostand aktualisierst.');
  const sync = () => {
    const extra = M.EXTRA.includes(kind.value);
    months.options[0].disabled = months.options[0].hidden = !extra; // „einmalig“ gibt es nur bei unregelmäßigen Einnahmen
    if (!extra && months.value === '0') months.value = '1';
    monthRow.hidden = !extra || months.value !== '12'; dateRow.hidden = months.value !== '0';
  };
  kind.addEventListener('change', () => { if (!f) months.value = { bonus: '12', zufluss: '0' }[kind.value] ?? '1'; sync(); });
  months.addEventListener('change', sync); sync();
  if (!f) pos.addEventListener('change', () => { if (pos.value && kind.value !== 'einkommen' && !M.EXTRA.includes(kind.value)) kind.value = suggest(); sync(); });
  const kids = [field('Art', kind), field('Bezeichnung', name, 'Zum Beispiel Gehalt, Geschenk, Hausgeld oder Sparplan.'), field('Betrag in €', val, 'Bei Gehalt und Bonus den Nettobetrag.'), field('Rhythmus', months), monthRow, dateRow, field('Gehört zu', pos)];
  if (f) kids.push(btn('Zahlung löschen', async (e) => { const d = e.target.closest('dialog'); try { await mutate((s) => { s.flows = s.flows.filter((x) => x.id !== f.id); }); d.close(); } catch (x) { toast(x.message); } }, 'link danger'));
  dialog(f ? 'Zahlung bearbeiten' : startKind === 'einkommen' ? 'Einnahme hinzufügen' : 'Zahlung hinzufügen', kids, 'Speichern', async () => {
    const data = { positionId: pos.value || null, name: readName(name), kind: kind.value, cents: readAmount(val), months: Number(months.value), month: monthRow.hidden || !month.value ? undefined : Number(month.value), date: dateRow.hidden ? undefined : readDate(date) };
    await mutate((s) => { if (f) Object.assign(s.flows.find((x) => x.id === f.id), data); else s.flows.push({ id: M.newId(), ...data }); });
  });
}

// ---------- Offline-Betrieb und Updates ----------
let updating = false;
if (!PREVIEW && 'serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  navigator.serviceWorker.register('sw.js').then((r) => {
    const ready = () => { if (r.waiting && navigator.serviceWorker.controller) { waitingSw = r.waiting; if (!document.querySelector('dialog')) render(); } };
    ready();
    r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', ready));
  }).catch(() => {});
}
start();
