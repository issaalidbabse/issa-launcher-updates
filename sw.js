// Issa car game service worker — offline after first online load.
// Core files are precached; textures/CDN files are cached as they are fetched
// (cache-first), so the big asset set is only stored once actually used.
const CACHE = 'issa-car-game-v3.205.0';
const CORE = ['./', './index.html', './game.html', './version.json', './manifest.webmanifest',
              './icons/icon-192.png', './icons/icon-512.png',
              './vendor/three.module.js', './vendor/addons/loaders/RGBELoader.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // version.json must stay fresh so in-game update checks see new releases
  if (url.pathname.endsWith('version.json')) {
    e.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }
  e.respondWith(caches.match(req, {ignoreSearch: true}).then(hit => {
    const net = fetch(req).then(res => {
      if (res && (res.ok || res.type === 'opaque')) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});
