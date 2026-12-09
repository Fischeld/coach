// Volleyball Coach – Offline-Unterstützung (immer zuerst Netz, sonst gespeicherte Version)
const CACHE = 'coach-v15';
const FILES = ['./app.html', './index.html', './manifest.json', './icon-16.png', './icon-32.png', './icon-128.png', './icon-ball.png', './icon-180.png', './icon-192.png', './icon-512.png', './icon-512-maskable.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  // Die GitHub-API nie abfangen oder cachen (Token, Datenstand). Fragmente wie #vcsetup=
  // sind nicht Teil der Anfrage; steht vcsetup trotzdem in der URL, ebenfalls nicht cachen.
  if (url.hostname === 'api.github.com' || url.href.indexOf('vcsetup') !== -1) return;
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }))
    .then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(cc => cc.put(req.url.split('?')[0], c)); } return res; })
    .catch(() => caches.match(req.url.split('?')[0]).then(r => r || caches.match('./app.html'))));
});
