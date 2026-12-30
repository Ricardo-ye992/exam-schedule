/*
 * Exam Schedule — service worker (PWA offline shell).
 *
 * Registered only from http(s) pages; the single-file file:// copy never registers it.
 *
 * VERSIONING (v1.3.0): BUILD_VERSION mirrors package.json / APP_VERSION (scripts/lint.mjs
 * fails when they drift). A release changes it, which changes this file's bytes, so the
 * browser installs the new worker on its next update check. The cache name follows the
 * version, and old caches are dropped on activate.
 *
 * Strategy: network-first for navigations (a refresh always sees a freshly published
 * index.html), cache-first for the static shell so the installed app opens offline.
 * A new worker waits (no unconditional skipWaiting) until the page tells it to take
 * over — the page shows a 「发现新版本，刷新后生效」 toast with a 刷新 button.
 */
const BUILD_VERSION = '1.7.0';
const CACHE_VERSION = 'exam-schedule-' + BUILD_VERSION;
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
      .catch(() => {})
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

  // version.json is the "is there a newer build?" indicator: always network-only, never cached.
  if (/\/version\.json$/.test(url.pathname)) {
    event.respondWith(fetch(req, { cache: 'no-store' }).catch(() => new Response('', { status: 503 })));
    return;
  }

  const isNavigation = req.mode === 'navigate' || url.pathname === '/' || /\/index\.html$/.test(url.pathname);
  if (isNavigation) {
    // Network-first: a reload after a release must land on the new index.html.
    event.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then((cached) => cached || caches.match('./')))
    );
    return;
  }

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
