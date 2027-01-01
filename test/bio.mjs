// Browsertest des Fingerabdrucks mit simuliertem Sensor: node test/bio.mjs [Ordner für Screenshots]
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import assert from 'node:assert/strict';
let pwr; try { pwr = createRequire(import.meta.url)('playwright'); } catch { pwr = createRequire('/')('playwright'); }
const { chromium, devices } = pwr, root = new URL('..', import.meta.url).pathname, shots = process.argv[2], PASS = 'nur ein test passwort';
const srv = spawn('python3', ['-m', 'http.server', '8126', '--bind', '127.0.0.1', '--directory', root + 'docs'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 900));
const b = await chromium.launch(), step = (s) => console.log('ok', s);
const open = async (hasPrf) => {
  const c = await b.newContext({ ...devices['Pixel 7'], locale: 'de-DE' }); c.setDefaultTimeout(8000);
  const p = await c.newPage(), cdp = await c.newCDPSession(p), errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf } });
  const B = (n) => p.getByRole('button', { name: n, exact: true });
  await p.goto('http://localhost:8126/'); const P = p.locator('input[type=password]');
  await P.nth(0).fill(PASS); await P.nth(1).fill(PASS); await p.getByLabel(/Mir ist klar/).check(); await B('Anlegen').click(); await p.locator('.hero').waitFor();
  const setup = async (pass) => { await p.locator('nav').getByText('Mehr').click(); await B('Fingerabdruck einrichten').click(); await p.locator('dialog input').fill(pass); await B('Einrichten').click(); };
  return { p, B, cdp, authenticatorId, errs, setup, P };
};
try {
  const { p, B, cdp, authenticatorId, errs, setup, P } = await open(true);
  await setup('falsches passwort'); await p.getByText('Passwort falsch').waitFor(); assert.equal((await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length, 0);
  await p.locator('dialog input').fill(PASS); await B('Einrichten').click(); await p.getByText('Fingerabdruck eingerichtet').waitFor(); step('eingerichtet, falsches Passwort abgelehnt');
  await p.reload(); await B('Mit Fingerabdruck entsperren').waitFor(); if (shots) await p.screenshot({ path: `${shots}/bio.png` });
  await B('Mit Fingerabdruck entsperren').click(); await p.locator('.hero').waitFor();
  await p.locator('nav').getByText('Mehr').click(); await p.getByLabel('Farben').selectOption('dark'); await p.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await p.reload(); await B('Mit Fingerabdruck entsperren').waitFor();
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false }); await B('Mit Fingerabdruck entsperren').click(); await p.getByText('nicht erkannt').waitFor(); assert.equal(await p.locator('.hero').count(), 0); step('fremder Finger bleibt draußen');
  await P.fill(PASS); await B('Mit Passwort entsperren').click(); await p.locator('.hero').waitFor(); assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'dark'); step('Fingerabdruck entsperrt und speichert, Passwort geht weiter');
  await p.locator('nav').getByText('Mehr').click(); await B('Passwort ändern').click(); const D = p.locator('dialog input'); await D.nth(0).fill(PASS); await D.nth(1).fill(PASS + '2'); await D.nth(2).fill(PASS + '2'); await B('Ändern').click(); await p.getByText('neu einrichten').waitFor();
  await p.reload(); await B('Entsperren').waitFor(); assert.equal(await B('Mit Fingerabdruck entsperren').count(), 0); step('Passwortwechsel schaltet alten Fingerabdruck ab');
  await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId }); // gesperrter Testsensor, neuer wird eingesetzt
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  await p.reload(); await P.fill(PASS + '2'); await B('Entsperren').click(); await p.locator('.hero').waitFor(); await setup(PASS + '2'); await p.getByText('Fingerabdruck eingerichtet').waitFor(); await B('Fingerabdruck ausschalten').click(); await p.getByText('Fingerabdruck ausgeschaltet').waitFor(); await p.reload(); await B('Entsperren').waitFor(); step('ausschalten');
  assert.deepEqual(errs, []);
  const alt = await open(false); await alt.setup(PASS); await alt.p.getByText('unterstützt das Entsperren').waitFor(); await alt.p.reload(); await alt.P.fill(PASS); await alt.B('Entsperren').click(); await alt.p.locator('.hero').waitFor(); step('Gerät ohne Unterstützung: klare Meldung, Passwort geht');
} finally { srv.kill(); await b.close(); }
