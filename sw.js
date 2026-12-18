// Offline support. The app shell is cached on install; data files are network-first (so the
// daily price update arrives), falling back to the cached copy offline. Card images are left to
// the browser's normal HTTP cache (caching cross-site images here would use a lot of storage).
const VERSION = "holocron-v1";
const SHELL = ["./", "index.html", "css/app.css", "js/app.js", "js/logic.js", "js/store.js", "js/mtg.js", "js/mtg-logic.js", "js/sync.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
const DATA = ["data/cards.json", "data/cm_products.json", "data/cm_prices.json", "data/decks.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll([...SHELL, ...DATA])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return; // only our own files
  // data/ and mtg/ (Magic cards and set files, cached as you open them) are network-first
  const isData = url.pathname.includes("/data/") || url.pathname.includes("/mtg/");
  if (isData) {
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  } else {
    // shell: cache first, refresh in the background
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      const net = fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); } return r; });
      return hit || net;
    }));
  }
});
