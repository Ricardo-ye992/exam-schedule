/*
 * Exam Schedule — service worker (PWA offline shell).
 *
 * Registered only from http(s) pages; the single-file file:// copy never registers it.
 * Strategy: cache-first for the app shell so the installed app opens offline; network
 * refreshes the shell in the background on every successful fetch. Bump CACHE_VERSION
 * whenever the shell files change (index.html reads APP_VERSION and does that for you
 * via the `?v=` query on registration, see registerServiceWorker() in index.html).
 */
const CACHE_VERSION = 'exam-schedule-v1';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './docs/icons/icon-192.png',
  './docs/icons/icon-512.png',
  './docs/icons/icon-maskable-512.png',
  './docs/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never intercept the OCR CDN

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const network = fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
