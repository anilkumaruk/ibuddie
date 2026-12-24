// iBuddie service worker. Lets the student app open without internet (Formula Bank, Tricks,
// Topics, Study Plan and past chats), while every online visit still gets the newest deploy:
//
// - Page loads are network-first. Online, the fresh index.html is used and a copy is kept;
//   offline, the kept copy opens instead (any app route, since the app is a single page).
// - /assets/* files have a content hash in their name, so a kept copy is never stale; they're
//   served from the copy, and copies no longer used by the current index.html are removed.
// - /api, other sites (Firebase, videos, fonts), and the admin and staff pages are never kept.
const SHELL = "ibuddie-shell-v1";
const OFFLINE = "ibuddie-offline-v2";
const OFFLINE_FILES = ["/offline.html", "/brand/pwa-icon-192.png"];
const KEEP = [SHELL, OFFLINE];
// Small brand images the app shows on almost every screen.
const BRAND = [
  "/brand/favicon.svg", "/brand/ibuddie-icon.svg", "/brand/ibuddie-wordmark-on-dark.svg", "/brand/ibuddie-wordmark-on-light.svg",
  "/brand/badges/badge-spark.svg", "/brand/badges/badge-mind.svg", "/brand/badges/badge-genius.svg", "/brand/badges/badge-voice.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(OFFLINE).then((c) => c.addAll(OFFLINE_FILES)),
      // Keep the app now: the first visit's files loaded before this worker existed.
      refreshShell().catch(() => {}),
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isStudentPage(url) {
  return !url.pathname.startsWith("/admin") && !url.pathname.startsWith("/staff") && !url.pathname.startsWith("/api/");
}

// The /assets/ files a saved index.html names directly.
function assetsIn(html) {
  return [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => new URL(m[1], self.location.origin).href);
}

// Fetch the current index.html, keep every file it loads, then keep the page itself, and drop
// old asset copies. The page is saved last: if Android stops the app halfway, the phone keeps
// the previous complete copy instead of a page whose files are missing (a blank white screen).
async function refreshShell(htmlResponse) {
  const res = htmlResponse || (await fetch("/", { cache: "no-store" }));
  if (!res.ok) return;
  const html = await res.clone().text();
  const cache = await caches.open(SHELL);
  const old = await cache.match("/", { ignoreVary: true });
  const isNewDeploy = !old || (await old.text()) !== html;
  await Promise.all(BRAND.map(async (u) => {
    if (await cache.match(u, { ignoreVary: true })) return;
    const r = await fetch(u).catch(() => null);
    if (r?.ok) await cache.put(u, r);
  }));
  const wanted = new Set(assetsIn(html));
  // Keep every named file, then the chunks those scripts import (e.g. "./ui-1a2b.js",
  // including lazy ones), following imports until nothing new turns up.
  const queue = [...wanted];
  while (queue.length) {
    const u = queue.shift();
    let r = await cache.match(u, { ignoreVary: true });
    if (!r) {
      const fresh = await fetch(u);
      if (!fresh.ok) throw new Error(`Couldn't keep ${u}`); // leave the previous copy in place
      await cache.put(u, fresh.clone());
      r = fresh;
    }
    if (!u.endsWith(".js")) continue;
    const js = await r.text();
    for (const m of js.matchAll(/["'`]\.\/([\w.-]+\.(?:js|css))["'`]/g)) {
      const dep = new URL(`/assets/${m[1]}`, self.location.origin).href;
      if (!wanted.has(dep)) { wanted.add(dep); queue.push(dep); }
    }
  }
  await cache.put("/", res);
  // After a new deploy, drop asset copies the new index.html doesn't name. That also drops
  // the current deploy's lazy chunks, which are simply kept again the next time they're used.
  if (isNewDeploy) {
    for (const req of await cache.keys()) {
      if (new URL(req.url).pathname.startsWith("/assets/") && !wanted.has(req.url)) await cache.delete(req);
    }
  }
}

// The saved app page, only if every file it loads is saved too. A page with missing files
// would open as a blank white screen, so the offline page is shown instead.
async function savedShell() {
  const cache = await caches.open(SHELL);
  const page = await cache.match("/", { ignoreVary: true });
  if (!page) return null;
  const html = await page.clone().text();
  for (const u of assetsIn(html)) {
    if (!(await cache.match(u, { ignoreVary: true }))) return null;
  }
  return page;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    if (!isStudentPage(url)) {
      event.respondWith(fetch(req).catch(() => caches.match("/offline.html")));
      return;
    }
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) event.waitUntil(refreshShell(res.clone()).catch(() => {}));
          return res;
        })
        .catch(async () => (await savedShell()) || caches.match("/offline.html"))
    );
    return;
  }

  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.open(SHELL).then(async (cache) => {
        const hit = await cache.match(req.url, { ignoreVary: true });
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  // Brand images and icons: use the network, fall back to a kept copy offline.
  if (url.pathname.startsWith("/brand/")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(SHELL).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req.url, { ignoreVary: true }))
    );
  }
});
