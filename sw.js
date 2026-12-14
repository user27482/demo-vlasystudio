const CACHE = 'vs-app-2';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  const own = url.origin === location.origin;
  if (!own && !/fonts\.(googleapis|gstatic)\.com$/.test(url.host)) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(r);
      if (res.ok || res.type === 'opaque') (await caches.open(CACHE)).put(r, res.clone());
      return res;
    } catch (err) {
      const hit = await caches.match(r, { ignoreSearch: own && r.mode === 'navigate' });
      if (hit) return hit;
      throw err;
    }
  })());
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'Vlasystudio', { body: d.body || '', tag: d.tag, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', data: { url: d.url || './' } }),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => list.forEach(c => c.postMessage({ sync: true })))
  ]));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = list.find(c => c.url.startsWith(self.registration.scope));
    if (win) {
      await win.focus();
      win.postMessage({ open: new URL(url).hash });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
