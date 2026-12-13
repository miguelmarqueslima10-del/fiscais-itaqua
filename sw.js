// Guarda só o "casco" do app. Os arquivos de PRC/quadra ficam em outro cache (fiscais-arquivos-v1),
// controlado pela tela "⬇️ Arquivos".
const CACHE = 'fiscais-app-v10';
const FILES = ['./', 'index.html', 'mapa.js', 'mapa.css', 'login.js', 'pdf.min.js', 'pdf.worker.min.js', 'config.js', 'zoneamento.webp', 'manifest.json'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('fiscais-app-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && !u.pathname.includes('/arquivos/')) { const c = r.clone(); caches.open(CACHE).then(ch => ch.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request).then(m => m || caches.match(e.request, { cacheName: 'fiscais-arquivos-v1' }))));
});
