// Offline support: the app's own files are cached so BookNest opens without a connection.
// Bump VERSION whenever any of these files change, so phones pick up the update.
const VERSION = 'booknest-v49';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/backup.js',
  './js/db.js',
  './js/engine.js',
  './js/epub.js',
  './js/flip.js',
  './js/fonts.js',
  './js/importer.js',
  './js/reader.js',
  './js/readtime.js',
  './js/textbook.js',
  './js/ui.js',
  './vendor/jszip.min.js',
  './vendor/pdf.min.mjs',
  './vendor/pdf.worker.min.mjs',
  './vendor/fonts/literata-latin-400-normal.woff2',
  './vendor/fonts/literata-latin-400-italic.woff2',
  './vendor/fonts/literata-latin-700-normal.woff2',
  './vendor/fonts/literata-latin-700-italic.woff2',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache first, then network; new network responses refresh the cache for next time.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(cached => {
      const network = fetch(req).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
