// Service Worker: Offline-Hülle der App und Push-Benachrichtigungen.
// Private Daten (API-Antworten) werden NICHT zwischengespeichert.
const CACHE = 'preis-tracker-shell-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icons/icon-192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/')));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(event.request);
      if (hit) return hit;
      const res = await fetch(event.request);
      if (res.ok) c.put(event.request, res.clone());
      return res;
    }));
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { notification: { title: 'Preis-Tracker', body: event.data ? event.data.text() : '' } }; }
  const n = data.notification || {};
  const title = n.title || 'Preis-Tracker';
  event.waitUntil(self.registration.showNotification(title, {
    body: n.body || '',
    tag: n.tag || undefined,
    lang: 'de-DE',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: n.navigate || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === target.origin && 'focus' in c) { await c.focus(); if ('navigate' in c) return c.navigate(target.href); return; }
    }
    return self.clients.openWindow(target.href);
  })());
});
