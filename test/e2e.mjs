// Browsertest: node test/e2e.mjs [Ordner für Screenshots]
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import assert from 'node:assert/strict';
let pwr; try { pwr = createRequire(import.meta.url)('playwright'); } catch { pwr = createRequire('/')('playwright'); }
const { chromium, devices } = pwr;
const root = new URL('..', import.meta.url).pathname, shots = process.argv[2], dir = mkdtempSync(tmpdir() + '/ft-');
const srv = spawn('python3', ['-m', 'http.server', '8123', '--bind', '127.0.0.1', '--directory', root + 'docs'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 900));
const b = await chromium.launch(), PASS = 'nur ein test passwort', URL_ = 'http://127.0.0.1:8123/';
const step = (s) => console.log('ok', s);
try {
  const ctx = await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE', acceptDownloads: true }); ctx.setDefaultTimeout(6000);
  const p = await ctx.newPage(), errs = [], reqs = [];
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text())); ctx.on('request', (r) => reqs.push(r.url()));
  const shot = async (n) => shots && p.screenshot({ path: `${shots}/${n}.png` });
  const B = (n) => p.getByRole('button', { name: n, exact: true }), tab = (n) => p.locator('nav').getByText(n, { exact: true }).click();
  await p.goto(URL_); await shot('1-start');
  await p.getByLabel('Passwort', { exact: false }).first().fill('kurz'); await B('Anlegen').click(); await p.getByText('Bitte mindestens 12 Zeichen').waitFor();
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const I = p.locator('.pw input'), eye = p.locator('.eye');
  await I.nth(0).fill('geheimes wort'); await I.nth(0).focus(); await eye.nth(0).click(); assert.equal(await I.nth(0).getAttribute('type'), 'text'); assert.ok(await I.nth(0).evaluate((n) => n === document.activeElement)); await shot('1b-anzeigen');
  await p.keyboard.press('Control+a'); await p.keyboard.press('Control+x'); assert.equal(await I.nth(0).inputValue(), '');
  await I.nth(1).focus(); await p.keyboard.press('Control+v'); assert.equal(await I.nth(1).inputValue(), 'geheimes wort'); assert.equal(await I.nth(1).getAttribute('type'), 'password');
  await B('Anlegen').click(); await p.locator('.error').waitFor(); assert.equal(await I.nth(0).getAttribute('type'), 'password'); await I.nth(1).fill(''); step('Auge, natives Ausschneiden und Einfügen');
  await p.locator('input[type=password]').nth(0).fill(PASS); await p.locator('input[type=password]').nth(1).fill(PASS);
  await p.getByLabel(/Mir ist klar/).check(); await B('Anlegen').click();
  await p.locator('.hero').waitFor(); step('Tresor angelegt'); await shot('2-ueberblick');
  const NETTO = (await p.locator('.hero').textContent()).match(/[\d.]+/)[0]; assert.ok(NETTO.length === 7);
  await p.locator('.chart').click({ position: { x: 150, y: 80 } }); assert.ok(!(await p.locator('.tip').textContent()).includes(NETTO));
  await p.getByRole('button', { name: '1 Jahr' }).click(); assert.ok(await p.locator('tbody tr').count() <= 14);
  await B('Beträge verbergen').click(); await p.getByText('•••• €').first().waitFor(); assert.ok(!(await p.locator('#app').textContent()).includes(NETTO)); await B('Beträge anzeigen').click(); await p.getByText(NETTO).first().waitFor();
  if (shots) await p.screenshot({ path: `${shots}/2b-ganz.png`, fullPage: true });
  const raw = await p.evaluate(() => new Promise((r) => { const o = indexedDB.open('finanztool'); o.onsuccess = () => { const g = o.result.transaction('tresor').objectStore('tresor').getAll(); g.onsuccess = () => { o.result.close(); r(JSON.stringify(g.result)); }; }; }));
  assert.ok(raw.includes('PBKDF2') && !/Wohnung|Bausparer|demo-/.test(raw)); step('Speicher enthält nur Chiffrat');
  assert.match(await p.evaluate(() => fetch('/index.html').then(() => 'offen', (e) => 'blockiert ' + e.name)), /blockiert/);
  assert.match(await p.evaluate(() => fetch('https://example.com').then(() => 'offen', () => 'blockiert')), /blockiert/); step('fetch durch CSP blockiert'); errs.length = 0;
  await tab('Mehr'); await B('Beispieldaten entfernen').click(); await B('Entfernen').click(); await tab('Zahlungen'); const D = p.locator('dialog'); const gone = () => D.waitFor({ state: 'detached' });
  await B('+ Einnahme').click(); await D.getByLabel('Bezeichnung').fill('Lohn'); await D.getByLabel('Betrag').fill('2.000'); await B('Speichern').click(); await gone();
  await B('+ Ausgabe').click(); await D.getByLabel('Bezeichnung').fill('Strom'); await D.getByLabel('Betrag').fill('1.200'); await D.getByLabel('Rhythmus').selectOption('12'); await B('Speichern').click(); await gone();
  const hero = async () => (await p.locator('.hero').textContent()).replace(/\s/g, ' '); assert.equal(await hero(), '1.900 €');
  await p.getByText('Strom').click(); await D.getByLabel('Betrag').fill('2.400'); await B('Speichern').click(); await gone(); assert.equal(await hero(), '1.800 €');
  await B('+ Einnahme').click(); await D.locator('select').first().selectOption('bonus'); await D.getByLabel('Bezeichnung').fill('Prämie'); await D.getByLabel('Betrag').fill('3.000'); await D.getByLabel('Kommt meist im').selectOption('4'); await B('Speichern').click(); await gone();
  assert.equal(await hero(), '1.800 €'); await p.getByText('meist im April').waitFor(); assert.match(await p.locator('.delta').textContent(), /3\.000/);
  await p.getByText('Prämie').click(); assert.equal(await D.getByLabel('Kommt meist im').inputValue(), '4'); await D.getByLabel('Rhythmus').selectOption('6'); await B('Speichern').click(); await gone(); assert.match(await p.locator('.delta').textContent(), /6\.000/);
  await B('+ Einnahme').click(); await D.locator('select').first().selectOption('zufluss'); await D.getByLabel('Bezeichnung').fill('Oma'); await D.getByLabel('Betrag').fill('100'); await B('Speichern').click(); await gone();
  await p.getByText('einmalig am').waitFor(); assert.equal(await hero(), '1.800 €'); assert.match(await p.locator('.delta').textContent(), /6\.100/);
  for (const n of ['Lohn', 'Strom', 'Prämie', 'Oma']) { await p.locator('.item', { hasText: n }).click(); await B('Zahlung löschen').click(); await gone(); } step('Einkommen und Zahlungen anlegen, ändern, löschen');
  await tab('Positionen');
  for (const [n, g] of [['BSV A', 'Langzeit'], ['BSV B', 'Schnell'], ['BSV C', 'Standard']]) { await B('Position hinzufügen').click(); await D.locator('select').first().selectOption('bausparer'); await D.getByLabel('Name', { exact: true }).fill(n); await D.getByLabel(/Aktueller Wert/).fill('5.000'); await D.getByLabel(/Tarifgruppe/).fill(g); await D.getByLabel(/Bausparsumme/).fill('20.000'); await D.getByLabel(/Darlehenszins/).fill(n === 'BSV A' ? 'x' : '1,95'); await B('Speichern').click(); if (n === 'BSV A') { await p.getByText('Darlehenszins: Bitte').waitFor(); await D.getByLabel(/Darlehenszins/).fill('2,1'); await B('Speichern').click(); } await gone(); }
  await p.getByText('BSV A').click(); await p.getByText('25 % der Bausparsumme').waitFor(); await p.getByText('2,1 %').waitFor();
  await B('Bearbeiten').click(); assert.equal(await D.getByLabel(/Tarifgruppe/).inputValue(), 'Langzeit'); await D.getByLabel(/Tarifgruppe/).fill('Kompakt'); await B('Speichern').click(); await gone(); await p.getByText('Kompakt').waitFor(); await shot('5-bau');
  for (const n of ['BSV A', 'BSV B', 'BSV C']) { await tab('Positionen'); await p.locator('.item', { hasText: n }).click(); await B('Bearbeiten').click(); await B('Position löschen').click(); await B('Löschen').click(); await gone().catch(() => {}); await p.locator('dialog').first().waitFor({ state: 'detached' }); }
  step('Drei Bausparer mit Tarifgruppe');
  await tab('Positionen');
  for (const [depot, name, wert] of [['Dep 1', 'Welt', '1.000'], ['Dep 2', 'World', '500']]) {
    await tab('Positionen'); await B('Position hinzufügen').click(); await D.locator('select').first().selectOption('etf'); await D.getByLabel('Name', { exact: true }).fill(depot); await D.getByLabel(/Aktueller Wert/).fill('9.999'); await B('Speichern').click(); await gone();
    await p.getByText(depot).click(); await B('Einzelwert hinzufügen').click(); await D.getByLabel('Name', { exact: true }).fill(name); await D.getByLabel(/Aktueller Gesamtwert/).fill(wert); await D.getByText('Freiwillig').click(); await D.getByLabel(/ISIN/).fill('falsch!'); await B('Speichern').click(); await p.getByText('Eine ISIN hat').waitFor(); await D.getByLabel(/ISIN/).fill('xx0000000017'); await D.getByLabel(/Stückzahl/).fill('12,5'); await D.getByLabel(/Kaufwert/).fill('400'); await B('Speichern').click(); await gone();
    assert.equal(await hero(), wert + ' €');
  }
  await B('Einzelwert hinzufügen').click(); await D.getByLabel('Name', { exact: true }).fill('Firma AG'); await D.locator('select').first().selectOption('aktie'); await D.getByLabel(/Aktueller Gesamtwert/).fill('250'); await B('Speichern').click(); await gone(); assert.equal(await hero(), '750 €');
  await B('Werte aktualisieren').click(); assert.equal(await D.getByLabel(/in €/).count(), 2); await D.getByLabel('Firma AG (Dep 2) in €').fill('300'); await B('Speichern').click(); await gone(); assert.equal(await hero(), '800 €');
  await tab('Positionen'); await B('Alle ETFs und Aktien ansehen').click(); await p.getByText('2 verschiedene Werte').waitFor(); assert.equal(await hero(), '1.800 €'); await p.getByText('Dep 1: 1.000').waitFor(); await B('Aktien').click(); assert.equal(await hero(), '300 €');
  for (const n of ['Dep 1', 'Dep 2']) { await tab('Positionen'); await p.locator('.item', { hasText: n }).click(); await B('Bearbeiten').click(); await B('Position löschen').click(); await B('Löschen').click(); await p.locator('dialog').first().waitFor({ state: 'detached' }); }
  step('Zwei Depots mit Einzelwerten');
  const plus = (y) => `${new Date().getFullYear() + y}-06-30`, row = (n) => p.locator('.row', { hasText: n }).first().locator('.num').textContent().then((x) => Number(x.replace(/[^\d]/g, '')));
  await tab('Positionen'); await B('Position hinzufügen').click(); await D.locator('select').first().selectOption('kredit'); await D.getByLabel('Name', { exact: true }).fill('Hauskredit'); await D.getByLabel(/Aktueller Wert/).fill('100.000'); await B('Speichern').click(); await gone();
  await p.getByText('Hauskredit').click(); await B('Kreditdaten eintragen').click(); await D.getByLabel(/Sollzins/).fill('2'); await D.getByLabel(/Monatsrate/).fill('100'); await D.getByLabel('Ende der Zinsbindung').fill(plus(5)); await B('Speichern').click(); await p.getByText('nicht einmal die Zinsen').waitFor();
  await D.getByLabel(/Monatsrate/).fill('800'); await B('Speichern').click(); await gone(); const rest = await row('Restschuld dann'); assert.ok(rest > 50000 && rest < 75000, rest);
  await B('Sondertilgung erfassen').click(); await D.getByLabel('Betrag in €').fill('10.000'); await B('Speichern').click(); await gone(); assert.equal(await hero(), '90.000 €'); const rest2 = await row('Restschuld dann'); assert.ok(rest - rest2 > 10000 && rest - rest2 < 12000);
  await tab('Zahlungen'); await p.locator('.item', { hasText: 'Kreditrate' }).waitFor();
  await tab('Positionen'); await B('Position hinzufügen').click(); await D.locator('select').first().selectOption('bausparer'); await D.getByLabel('Name', { exact: true }).fill('BSV X'); await D.getByLabel(/Aktueller Wert/).fill('20.000'); await B('Speichern').click(); await gone();
  await p.getByText('BSV X').click(); await B('Angaben zur Zuteilung').click(); await D.getByLabel('Bausparsumme in €', { exact: true }).fill('30.000'); await D.getByLabel(/Rate im Darlehen/).fill('300'); await D.getByLabel('Zuteilung laut Bausparkasse').fill(plus(3)); await B('Speichern').click(); await gone(); await p.getByText('Juni ' + (new Date().getFullYear() + 3)).waitFor();
  await B('Bearbeiten').click(); await D.getByLabel('Name', { exact: true }).fill('BSV Y'); await B('Speichern').click(); await gone(); await p.getByText('Juni ' + (new Date().getFullYear() + 3)).waitFor(); // Angaben überleben das Bearbeiten
  await tab('Positionen'); await p.getByText('Hauskredit').click(); await p.getByText('Rechtzeitig zuteilungsreif').waitFor(); assert.ok(Math.abs(await row('Noch zu finanzieren') - (rest2 - 30000)) <= 1 && rest2 > 31000, rest2);
  await p.getByLabel(/BSV Y/).uncheck(); assert.equal(await row('Noch zu finanzieren'), rest2); await p.getByLabel(/BSV Y/).check();
  await tab('Überblick'); await p.getByText('Zinsbindung: Hauskredit').click(); await B('Kreditdaten ändern').waitFor();
  for (const n of ['Hauskredit', 'BSV Y']) { await tab('Positionen'); await p.locator('.item', { hasText: n }).click(); await B('Bearbeiten').click(); await B('Position löschen').click(); await B('Löschen').click(); await p.locator('dialog').first().waitFor({ state: 'detached' }); }
  step('Kredit, Zinsbindung und Bausparer');
  await tab('Überblick'); await p.getByText('Womit möchtest du').waitFor(); await shot('4-leer'); await tab('Positionen');
  const add = async (type, name, val) => { await B('Position hinzufügen').click(); const d = p.locator('dialog'); await d.locator('select').first().selectOption(type); await d.getByLabel('Name').fill(name); await d.getByLabel(/Aktueller Wert/).fill(val); await B('Speichern').click(); await d.waitFor({ state: 'detached' }); };
  await add('sonstiges', 'Gold', '1'); await tab('Überblick'); await B('Werte aktualisieren').click(); await p.locator('dialog').getByLabel('Gold in €').fill('x'); await B('Speichern').click(); await p.getByText('Gold: Bitte').waitFor(); await p.locator('dialog').getByLabel('Gold in €').fill('0'); await B('Speichern').click(); await p.getByText('1 Wert aktualisiert').waitFor(); await tab('Positionen');
  await add('etf', '<img src=x onerror=alert(1)>', '1.000,50'); await add('kredit', 'Testkredit', '400');
  assert.equal(await p.locator('#app img').count(), 0);
  await tab('Überblick'); assert.equal((await p.locator('.hero').textContent()).replace(/\s/g, ' '), '601 €'); step('Eingaben, Summe, kein HTML aus Namen');
  await p.getByText('noch kein Backup').waitFor();
  await tab('Mehr'); let [dl] = await Promise.all([p.waitForEvent('download'), B('Verschlüsseltes Backup erstellen').click()]);
  const file = dir + '/b.json'; await dl.saveAs(file); assert.ok(!readFileSync(file, 'utf8').includes('Testkredit')); await shot('3-mehr');
  const pick = async (name, f) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), B(name).click()]); await c.setFiles(f); };
  await pick('Backup prüfen', file); await p.locator('dialog input').fill(PASS); await B('Prüfen').click(); await p.getByText('Backup in Ordnung: 3 Positionen').waitFor(); step('Backup erstellt und geprüft');
  writeFileSync(dir + '/kaputt.json', '{"a":1}'); await pick('Backup prüfen', dir + '/kaputt.json'); await p.getByText('keine gültige Backup-Datei').waitFor();
  await B('Passwort ändern').click(); const P = p.locator('dialog input'); await P.nth(0).fill(PASS); await P.nth(1).fill(PASS + '2'); await P.nth(2).fill(PASS + '2'); await B('Ändern').click(); await p.getByText('Passwort geändert').waitFor();
  await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); srv.kill(); await ctx.setOffline(true); await p.reload();
  await p.locator('input[type=password]').fill(PASS); await B('Entsperren').click(); await p.getByText('Passwort falsch').waitFor();
  await p.locator('input[type=password]').fill(PASS + '2'); await B('Entsperren').click(); await p.locator('.hero').waitFor(); step('Offline neu gestartet, altes Passwort abgelehnt, neues geht');
  const p2 = await ctx.newPage(); await p2.goto(URL_); await p2.locator('input[type=password]').fill(PASS + '2'); await p2.getByRole('button', { name: 'Entsperren' }).click(); await p2.locator('.hero').waitFor();
  await p2.evaluate(() => (location.hash = '#/positionen')); await p2.getByText('Testkredit').click(); await p2.getByRole('button', { name: 'Neuer Wert' }).click(); await p2.locator('dialog input').first().fill('300'); await p2.getByRole('button', { name: 'Speichern' }).click(); await p2.locator('dialog').waitFor({ state: 'detached' });
  await p.bringToFront(); await tab('Positionen'); await p.getByText('Testkredit').click(); await B('Neuer Wert').click(); await p.locator('dialog input').first().fill('200'); await B('Speichern').click(); await p.getByText('anderen Fenster').waitFor(); step('Zweites Fenster überschreibt nichts'); await p2.close();
  await B('Passwort vergessen: alles löschen').click(); await p.locator('dialog input').fill('löschen'); await B('Endgültig löschen').click(); await p.getByText('Neu anlegen').waitFor();
  await pick('Backup wiederherstellen', file); await p.locator('dialog input').fill(PASS); await B('Wiederherstellen').click(); await p.locator('.hero').waitFor(); await p.reload(); await p.locator('input[type=password]').fill(PASS); await B('Entsperren').click(); await p.locator('.hero').waitFor();
  assert.equal((await p.locator('.hero').textContent()).replace(/\s/g, ' '), '601 €'); step('Alles gelöscht und aus Backup wiederhergestellt');
  await p.evaluate(() => { const o = Date.now; Date.now = () => o() + 6 * 60_000; document.dispatchEvent(new Event('visibilitychange')); }); await p.getByText('Automatisch gesperrt').waitFor(); assert.equal(await p.locator('.hero').count(), 0); step('Automatische Sperre');
  assert.deepEqual(errs, []); assert.ok(reqs.every((u) => u.startsWith(URL_) || u.startsWith('blob:') || u === 'https://example.com/'), reqs.join()); step('keine Fehler, keine fremden Anfragen');
} finally { srv.kill(); await b.close(); }
