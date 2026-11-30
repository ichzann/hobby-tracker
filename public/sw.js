// Service worker: makes the app installable and receives push notifications.
// It does not cache app data, so you always see fresh check-ins.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Needed for "Add to Home Screen" on some Android browsers; just passes requests through.
self.addEventListener('fetch', () => {});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Hobby Tracker', body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Hobby Tracker', {
    body: d.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: d.tag,
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = all.find(c => new URL(c.url).origin === self.location.origin);
    if (open) { await open.focus(); return open.navigate?.(url); }
    return self.clients.openWindow(url);
  })());
});
