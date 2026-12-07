// Volleyball Coach – Offline-Unterstützung (immer zuerst Netz, sonst gespeicherte Version)
const CACHE = 'coach-v3';
const FILES = ['./app.html', './manifest.json', './icon-180.png', './icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }))
    .then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(cc => cc.put(req.url.split('?')[0], c)); } return res; })
    .catch(() => caches.match(req.url.split('?')[0]).then(r => r || caches.match('./app.html'))));
});
