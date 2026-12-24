// Offline support.
// - The app itself (shell) is cached per version and replaced when a new version is published.
// - Card data (data/, mtg/, fab/, sorcery/, onepiece/ and pokemon/) opens from the saved copy at once and is refreshed in the background
//   (Ofek's choice, for slow train hotspots); when a newer copy arrives the open pages are told, and they swap it in. The first
//   visit, with nothing saved, waits for the network. It lives in its own cache that survives app updates.
// - Card pictures (SWU-DB, Scryfall, Flesh and Blood's picture server, official site) are kept once seen and shown from the saved copy, so
//   binders and decks still have their pictures without a connection. Up to MAX_IMAGES, oldest dropped first.
const VERSION = "holocron-v1";
const DATA_CACHE = "collector-data-v1";
const IMG_CACHE = "collector-img-v1";
const SAVED = "collector-saved-v1"; // "Save for offline" copies: never trimmed, written by the page (offline.js)
const MAX_IMAGES = 3000;
const IMG_HOSTS = new Set(["cdn.swu-db.com", "cards.scryfall.io", "cdn.svc.asmodee.net", "legendstory-production-s3-public.s3.amazonaws.com", "tcgplayer-cdn.tcgplayer.com"]);
// Sorcery pictures: the separate picture site, on this site's own host
const isPicture = (url) => IMG_HOSTS.has(url.hostname) || url.hostname === "wsrv.nl" || (url.origin === self.location.origin && url.pathname.startsWith("/collector-sorcery-images/img/"));
// A light picture (Lighter pictures: Scryfall's small one, or a wsrv.nl copy) whose full picture is already saved shows the full one,
// so nothing already downloaded is fetched again.
function fullOf(url) {
  if (url.hostname === "cards.scryfall.io" && url.pathname.startsWith("/small/")) return url.origin + url.pathname.replace("/small/", "/normal/");
  if (url.hostname === "wsrv.nl") return url.searchParams.get("url");
  return null;
}
const SHELL = ["./", "index.html", "css/app.css", "js/boot.js", "js/intro.js", "js/app.js", "js/logic.js", "js/store.js", "js/mtg.js", "js/mtg-logic.js", "js/fab.js", "js/fab-logic.js", "js/fab-starters.js", "js/sorcery.js", "js/sorcery-logic.js", "js/sorcery-starters.js", "js/onepiece.js", "js/onepiece-logic.js", "js/onepiece-starters.js", "js/pokemon.js", "js/pokemon-logic.js", "js/pokemon-starters.js", "js/mtg-starters.js", "js/sync.js", "js/offline.js", "js/covers.js", "js/collection.js", "js/search.js", "js/graded.js", "js/links.js", "js/back.js", "js/binder-name.js", "js/binder-list.js", "js/redraw.js", "js/row-drag.js", "manifest.webmanifest",
  "icons/icon-192-v2.png", "icons/icon-512-v2.png", "icons/apple-touch-icon-v2.png", "icons/wordmark.png", "icons/stars.svg"];
const DATA = ["data/cards.json", "data/cm_products.json", "data/cm_prices.json", "data/decks.json"];
const KEEP = new Set([VERSION, DATA_CACHE, IMG_CACHE, SAVED]);

self.addEventListener("install", (e) => {
  e.waitUntil(Promise.all([
    // cache: "reload" skips the browser's own copy, so a new version never stores files from the one before
    caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))),
    caches.open(DATA_CACHE).then((c) => c.addAll(DATA)),
  ]).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  // only old app versions go; saved card data and pictures stay
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => !KEEP.has(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Card data is kept gzip-compressed (about a third of the size) and unpacked when it's used. x-tag keeps the server's ETag (or
// Last-Modified), so the background check can ask "changed since?" and usually get a tiny 304 answer.
const tagOf = (r) => r.headers.get("etag") || r.headers.get("last-modified") || "";
function packed(r) {
  const tag = tagOf(r);
  if (typeof CompressionStream === "undefined") return new Response(r.body, { headers: { "content-type": "application/json", "x-tag": tag } });
  return new Response(r.body.pipeThrough(new CompressionStream("gzip")), { headers: { "content-type": "application/json", "x-gz": "1", "x-tag": tag } });
}
const refreshing = new Map();
/** Fetches a newer copy of one card data file in the background; if it changed, saves it and tells the open pages. */
function refreshData(url, tag) {
  if (refreshing.has(url)) return refreshing.get(url);
  const p = (async () => {
    const ask = !tag ? {} : /^(W\/)?"/.test(tag) ? { "if-none-match": tag } : { "if-modified-since": tag };
    const r = await fetch(url, { cache: "no-store", headers: ask });
    if (r.status === 304 || !r.ok) return;
    if (tag && tagOf(r) === tag) return;
    await (await caches.open(DATA_CACHE)).put(url, packed(r));
    for (const w of await self.clients.matchAll({ type: "window" })) w.postMessage({ type: "data-updated", path: new URL(url).pathname });
  })().catch(() => { /* offline or slow: keep the saved copy */ }).finally(() => refreshing.delete(url));
  refreshing.set(url, p);
  return p;
}
function unpacked(hit) {
  if (!hit || !hit.headers.get("x-gz")) return hit;
  return new Response(hit.body.pipeThrough(new DecompressionStream("gzip")), { headers: { "content-type": "application/json" } });
}

let trimming = false;
async function trimImages() {
  if (trimming) return;
  trimming = true;
  try {
    const c = await caches.open(IMG_CACHE), keys = await c.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_IMAGES))) await c.delete(k);
  } catch { /* trimming is best effort */ }
  trimming = false;
}

const url0 = (u) => u.origin + u.pathname; // a data file's address without ?query

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (isPicture(url)) {
    // the page downloading for "Save for offline" stores the copy itself
    if (e.request.cache === "no-store") return;
    // pictures: saved copy first, otherwise download and save it
    e.respondWith(caches.open(IMG_CACHE).then(async (c) => {
      const hit = (await caches.open(SAVED).then((s) => s.match(e.request, { ignoreVary: true }))) || (await c.match(e.request, { ignoreVary: true }));
      if (hit) return hit;
      const full = fullOf(url);
      if (full) {
        const big = (await caches.open(SAVED).then((s) => s.match(full, { ignoreVary: true, ignoreSearch: true }))) || (await c.match(full, { ignoreVary: true, ignoreSearch: true }));
        if (big) return big;
      }
      const r = await fetch(e.request);
      if (r.ok || r.type === "opaque") {
        c.put(e.request, r.clone()).then(() => { if (Math.random() < 0.05) trimImages(); }).catch(() => trimImages());
      }
      return r;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return; // other sites (sync) go straight to the network
  // the opening video goes straight to the network: browsers ask for videos in parts, which a saved copy can't answer
  if (e.request.headers.has("range") || url.pathname.endsWith(".mp4")) return;
  const isData = url.pathname.includes("/data/") || url.pathname.includes("/mtg/") || url.pathname.includes("/fab/") || url.pathname.includes("/sorcery/") || url.pathname.includes("/onepiece/") || url.pathname.includes("/pokemon/");
  if (isData && e.request.cache !== "no-store") {
    // saved copy first (this game's data from the last visit), checked for a newer one in the background
    const key = url0(url);
    e.respondWith((async () => {
      const hit = (await (await caches.open(DATA_CACHE)).match(key)) || (await caches.match(e.request, { ignoreSearch: true }));
      if (hit) { e.waitUntil(refreshData(key, hit.headers.get("x-tag") || "")); return unpacked(hit); }
      const r = await fetch(e.request);
      if (r.ok) { const copy = r.clone(); caches.open(DATA_CACHE).then((c) => c.put(key, packed(copy))).catch(() => {}); }
      return r;
    })());
  } else if (isData) {
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok && e.request.cache !== "no-store") { const copy = r.clone(); caches.open(DATA_CACHE).then((c) => c.put(e.request, packed(copy))).catch(() => {}); }
      return r;
    }).catch(async () => unpacked(await caches.match(e.request, { ignoreSearch: true }))));
  } else {
    // app files: cache first, refresh in the background
    e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      // no-cache: ask the site whether the file changed, so the browser's own copy can't hold back an update
      const net = (e.request.mode === "navigate" ? fetch(e.request) : fetch(e.request, { cache: "no-cache" })).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); } return r; });
      return hit || net;
    }));
  }
});
