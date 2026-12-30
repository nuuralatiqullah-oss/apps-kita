// Network first, cached copy when offline. Only this site's own files.
const CACHE = 'kita-v10';
const FILES = ['./', 'index.html', 'app.css', 'config.js', 'manifest.webmanifest', 'vendor/supabase.js',
  'js/setup.js', 'js/content.js', 'js/store.js', 'js/app.js', 'icons/icon-192.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

self.addEventListener('push', e => {
  let message = {};
  try { message = e.data.json(); } catch (err) { /* empty message */ }
  e.waitUntil(self.registration.showNotification(message.title || 'Apps Kita', { body: message.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(open => (open[0] ? open[0].focus() : self.clients.openWindow('./'))));
});
