/**
 * sw.js — offline support.
 * Network-first for same-origin GETs (so edits show up immediately while
 * developing), falling back to the precached copy when offline.
 * Bump CACHE_NAME when shipping a new version.
 */

const CACHE_NAME = 'prism-grid-v4';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/main.css',
  './css/animations.css',
  './js/main.js',
  './js/config.js',
  './js/shapes.js',
  './js/levels.js',
  './js/daily.js',
  './js/engine.js',
  './js/renderer.js',
  './js/input.js',
  './js/storage.js',
  './js/audio.js',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Revalidate with the server so a new release is picked up on the next
  // launch instead of being served from the browser's HTTP cache.
  // (Navigation requests can't be re-constructed with an init object.)
  const network = request.mode === 'navigate' ? request : new Request(request, { cache: 'no-cache' });

  event.respondWith(
    fetch(network)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: true });
        if (cached) return cached;
        if (request.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      })
  );
});
