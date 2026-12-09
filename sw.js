// Intentionally network-only for ALL website pages, APIs, images and scripts.
// The cache contains only the generic offline notice and fixed app icons.
const VERSION = '0.1.0-1';
const PREFIX = 'gg-app-static-';
const CACHE = PREFIX + VERSION;
const OFFLINE = '/mobile/offline.html';
const STATIC = [OFFLINE, '/mobile/icons/icon-192.png', '/mobile/icons/icon-512.png', '/mobile/icons/maskable-512.png', '/mobile/icons/apple-touch-icon.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(STATIC)));
  // Do not skipWaiting: never replace a worker during a payment or upload.
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)))));
  // No clients.claim: first install must not take over an active transaction.
});
self.addEventListener('message', event => {
  if (event.data?.type === 'GG_ACTIVATE_UPDATE') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request).catch(async () => {
    const cached = await caches.open(CACHE).then(cache => cache.match(OFFLINE));
    if (!cached) return new Response('Offline. Your payment or booking status is not confirmed. Reconnect and check the original order.', {status:503, headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
    return new Response(await cached.text(), {status:503, headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
  }));
});
