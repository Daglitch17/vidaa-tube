/* VidaaTube — the phone page's service worker: it only lets Android install the page, so that it shows up in
   YouTube's Share menu. Nothing is kept offline: the page needs the bridge anyway. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request));
});
