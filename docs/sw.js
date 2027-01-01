// Offline-Betrieb: Nach der Installation kommt alles aus dem Cache, nie aus dem Netz.
// Bei jeder Änderung an der App VERSION erhöhen, sonst bekommen installierte Geräte kein Update.
const VERSION = '0.6.0';
const CACHE = 'finanztool-' + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/ui.js', 'js/model.js', 'js/crypto.js', 'js/store.js', 'js/demo.js', 'js/bio.js', 'js/plan.js', 'js/chart.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('finanztool-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'aktualisieren') self.skipWaiting(); });
self.addEventListener('fetch', (e) => e.respondWith((async () => {
  const c = await caches.open(CACHE);
  return (await c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true })) ?? new Response('', { status: 404 });
})()));
