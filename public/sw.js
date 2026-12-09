// iBuddie service worker. Deliberately small: it never caches the app or API responses (every
// deploy must reach students at once). It only keeps an offline page, shown when a page load
// fails because there's no connection. Required for the Android app (installable web app).
const CACHE = "ibuddie-offline-v2";
const OFFLINE = ["/offline.html", "/brand/pwa-icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return; // assets and /api go straight to the network
  event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
});
