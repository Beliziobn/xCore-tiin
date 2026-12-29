/* SIGRE Quêssua Service Worker — enables instant Android WebAPK & Windows standalone install
 * Network-first for navigation & zero interference with /api, /downloads, Supabase, or Firebase.
 */
const CACHE_NAME = 'sigre-app-shell-v2-4-1';
const CORE_SHELL_ASSETS = [
  '/manifest.json',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/favicon.webp',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_SHELL_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('sigre-app-shell-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Never intercept cross-origin APIs (Supabase, Firebase, Google Fonts/Maps) or local API/binary routes
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/api' ||
    url.pathname.startsWith('/downloads/') ||
    url.pathname.startsWith('/socket.io')
  ) {
    return;
  }

  // Navigation requests: always network-first, fallback to cached shell only when offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => (await caches.match('/')) || (await caches.match(req)) || Response.error())
    );
    return;
  }

  // Static app icons / manifest: cache-first with background refresh
  if (CORE_SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => undefined);
            }
            return res;
          })
          .catch(() => cached);
        return cached || net;
      })
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  const notif = event.notification;
  const data = (notif && notif.data) || {};
  const route = typeof data.route === 'string' ? data.route : '';
  const id = typeof data.id === 'string' ? data.id : '';
  notif.close();

  const targetUrl = route
    ? `/?notifRoute=${encodeURIComponent(route)}${id ? `&notifId=${encodeURIComponent(id)}` : ''}`
    : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'sigre-notification-click',
            id,
            route,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

