// Browsertest der Vorschau-Datei: node test/vorschau.mjs [Ordner für Screenshots]
import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
let pwr; try { pwr = createRequire(import.meta.url)('playwright'); } catch { pwr = createRequire('/')('playwright'); }
const { chromium, devices } = pwr, root = new URL('..', import.meta.url).pathname, shots = process.argv[2], step = (s) => console.log('ok', s);
const b = await chromium.launch();
try {
  await Promise.all(['light', 'dark'].map(async (scheme) => {
    const c = await b.newContext({ ...devices['Pixel 7'], colorScheme: scheme }), v = (c.setDefaultTimeout(6000), await c.newPage()), e = []; v.on('pageerror', (x) => e.push(x.message)); v.on('console', (m) => m.type() === 'error' && e.push(m.text()));
    await v.goto('file://' + root + 'vorschau.html'); await v.getByRole('button', { name: /Demo ansehen/ }).click(); await v.locator('.chart').waitFor();
    for (const [i, t] of ['Überblick', 'Positionen', 'Zahlungen', 'Mehr'].entries()) { await v.locator('nav').getByText(t, { exact: true }).click(); await v.waitForTimeout(80); assert.ok(!(await v.locator('#app').innerText()).includes('[object')); assert.ok(await v.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (shots) await v.screenshot({ path: `${shots}/v-${scheme}-${i}.png`, fullPage: true }); }
    await v.locator('nav').getByText('Positionen').click(); await v.locator('.item').first().click(); await v.waitForTimeout(80); assert.ok(!(await v.locator('#app').innerText()).includes('[object')); if (shots) await v.screenshot({ path: `${shots}/v-${scheme}-4.png`, fullPage: true });
    await v.locator('nav').getByText('Positionen').click(); await v.getByText('Depot A').click(); await v.waitForTimeout(80); assert.ok(!(await v.locator('#app').innerText()).includes('[object')); if (shots) await v.screenshot({ path: `${shots}/v-${scheme}-6.png`, fullPage: true });
    await v.locator('nav').getByText('Positionen').click(); await v.getByRole('button', { name: 'Alle ETFs und Aktien ansehen' }).click(); await v.waitForTimeout(80); assert.ok(!(await v.locator('#app').innerText()).includes('[object')); if (shots) await v.screenshot({ path: `${shots}/v-${scheme}-7.png`, fullPage: true });
    for (const [i, n] of [[8, 'Wohnungskredit'], [9, 'Bausparer 2']]) { await v.locator('nav').getByText('Positionen').click(); await v.locator('.item', { hasText: n }).click(); await v.waitForTimeout(80); assert.ok(!(await v.locator('#app').innerText()).includes('[object')); assert.ok(await v.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (shots) await v.screenshot({ path: `${shots}/v-${scheme}-${i}.png`, fullPage: true }); }
    await v.locator('nav').getByText('Überblick').click(); await v.getByRole('button', { name: 'Werte aktualisieren' }).click(); if (shots) await v.screenshot({ path: `${shots}/v-${scheme}-5.png` });
    assert.deepEqual(e, []);
  }));
  step('Vorschau hell und dunkel');
} finally { await b.close(); }
