// Network first, cached copy when offline. Only this site's own files.
const CACHE = 'kita-v3';
const FILES = ['./', 'index.html', 'app.css', 'config.js', 'manifest.webmanifest', 'vendor/supabase.js',
  'js/setup.js', 'js/content.js', 'js/store.js', 'js/app.js', 'icons/icon-192.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
