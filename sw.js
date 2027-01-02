// Offline support.
// - The app itself (shell) is saved per version, all files together, and replaced as a whole when a new version is published. Its files
//   are never refreshed one by one: that once left an iPad with the new styles and the old code.
// - Card data (data/, mtg/, fab/, sorcery/, onepiece/, pokemon/, cyberpunk/ and lorcana/) opens from the saved copy at once and is refreshed in the background
//   (Ofek's choice, for slow train hotspots); when a newer copy arrives the open pages are told, and they swap it in. The first
//   visit, with nothing saved, waits for the network. It lives in its own cache that survives app updates.
//   Only files whose content changed are downloaded again: each deploy lists a fingerprint per file (data-versions.json, made by
//   tools/data_versions.py), because GitHub Pages gives every file a new ETag on every deploy, changed or not.
// - Card pictures (SWU-DB, Scryfall, Flesh and Blood's picture server, official site) are kept once seen and shown from the saved copy, so
//   binders and decks still have their pictures without a connection. Up to MAX_IMAGES, oldest dropped first.
const VERSION = "holocron-v1"; // the deploy fills in a version made from the app files' content (tools/stamp_version.py)
const PRINTS = {}; // and the fingerprint of every app file, so an install never saves a file of another version
const DATA_CACHE = "collector-data-v1";
const IMG_CACHE = "collector-img-v1";
const ART = "collector-art-v1"; // the opening video, logos and symbols: kept through app updates
const SAVED = "collector-saved-v1"; // "Save for offline" copies: never trimmed, written by the page (offline.js)
const MAX_IMAGES = 3000;
const IMG_HOSTS = new Set(["cdn.swu-db.com", "cards.scryfall.io", "cdn.svc.asmodee.net", "legendstory-production-s3-public.s3.amazonaws.com", "tcgplayer-cdn.tcgplayer.com", "assets.tcgdex.net"]);
// Sorcery pictures: the separate picture site, on this site's own host
const isPicture = (url) => IMG_HOSTS.has(url.hostname) || url.hostname === "wsrv.nl" || (url.origin === self.location.origin && url.pathname.startsWith("/collector-sorcery-images/img/"));
// A light picture (Lighter pictures: Scryfall's small one, or a wsrv.nl copy) whose full picture is already saved shows the full one,
// so nothing already downloaded is fetched again.
function fullOf(url) {
  if (url.hostname === "cards.scryfall.io" && url.pathname.startsWith("/small/")) return url.origin + url.pathname.replace("/small/", "/normal/") + url.search;
  if (url.hostname === "wsrv.nl") return url.searchParams.get("url");
  return null;
}
const SHELL = ["./", "index.html", "css/app.css", "css/opening.css", "js/boot.js", "js/intro.js", "js/app.js", "js/logic.js", "js/store.js", "js/mtg.js", "js/mtg-logic.js", "js/fab.js", "js/fab-logic.js", "js/fab-starters.js", "js/sorcery.js", "js/sorcery-logic.js", "js/sorcery-starters.js", "js/onepiece.js", "js/onepiece-logic.js", "js/onepiece-starters.js", "js/pokemon.js", "js/pokemon-logic.js", "js/pokemon-starters.js", "js/cyberpunk.js", "js/cyberpunk-logic.js", "js/cyberpunk-starters.js", "js/lorcana.js", "js/lorcana-logic.js", "js/lorcana-starters.js", "js/mtg-starters.js", "js/sync.js", "js/offline.js", "js/covers.js", "js/icons.js", "js/collection.js", "js/search.js", "js/price-sort.js", "js/shop.js", "js/starters.js", "js/bling.js", "js/wants.js", "js/wish.js", "js/controls.js", "js/graded.js", "js/links.js", "js/back.js", "js/binder-name.js", "js/binder-list.js", "js/redraw.js", "js/row-drag.js", "js/style-a.js", "js/scanner.js", "js/scan-core.js", "js/scan-game.js", "manifest.webmanifest",
  "icons/icon-192-v3.png", "icons/icon-512-v3.png", "icons/apple-touch-icon-v3.png", "icons/wordmark-v2.png", "icons/stars.svg"];
const DATA = ["data/cards.json", "data/cm_products.json", "data/cm_prices.json", "data/decks.json"];
// What the start needs besides the app itself. The video keeps its name for as long as it stays the same.
const VIDEO = "media/intro-v5.mp4";
const START = [VIDEO, ...["swu.png", "mtg.png", "fab.png", "sorcery.png", "onepiece.webp", "pokemon.png", "cyberpunk.webp", "lorcana.svg"].map((f) => "logos/" + f)];
const isArt = (path) => /^(media|logos|aspects|mana|symbols|opattr)\//.test(path);
const KEEP = new Set([VERSION, DATA_CACHE, IMG_CACHE, ART, SAVED]);
// Saved copies are always looked up by exact address in the one cache they belong to. caches.match() waits for every cache, and
// ignoreSearch reads through every entry (chromium: cache_storage.cc MatchAllCachesImpl, cache_storage_cache.cc QueryCache): with
// thousands of saved card pictures each app file waited for that, seconds on a phone.

self.addEventListener("install", (e) => {
  e.waitUntil(Promise.all([
    saveShell(),
    // the first visit saves the Star Wars data for offline use; after that the saved copy stays, and refreshData keeps it current.
    // A failure here doesn't hold back the new app version: the data is saved the next time it loads.
    ...DATA.map((u) => firstSave(new URL(u, self.registration.scope).href).catch(() => {})),
    ...START.map((u) => firstArt(new URL(u, self.registration.scope).href).catch(() => {})),
  ]).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  // only old app versions go; saved card data and pictures stay
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => !KEEP.has(k)).map((k) => caches.delete(k)))).then(oldVideos).then(() => self.clients.claim()));
});

// The page asks which version it would get now, and offers Update when it runs another one (js/app.js).
self.addEventListener("message", (e) => { if (e.data?.type === "version") e.ports[0]?.postMessage(VERSION); });

const shellUrl = (u) => new URL(u, self.registration.scope).href;
const PRINT_OF = new Map(SHELL.map((u) => [shellUrl(u), PRINTS[u] || ""]));
/** Saves every app file of this version, or none: with one file missing or wrong, the version before stays and the browser tries again. */
async function saveShell() {
  const files = await Promise.all(SHELL.map(async (u) => [shellUrl(u), await shellFile(u)]));
  const c = await caches.open(VERSION);
  await Promise.all(files.map(([key, r]) => c.put(key, r)));
}
/** One app file, exactly as published. Right after a deploy a server on the way can still answer with the file before it. */
async function shellFile(u) {
  const want = PRINTS[u];
  for (let i = 0; ; i++) {
    try {
      // reload skips the browser's own copy, ?v= the copies of servers on the way
      const r = await fetch(new Request(want ? `${shellUrl(u)}?v=${want}${i || ""}` : shellUrl(u), { cache: "reload" }));
      if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
      const body = await r.arrayBuffer();
      if (want && (await hashOf(body)) !== want) throw new Error(`${u}: not this version's file`);
      return new Response(body, { headers: { "content-type": r.headers.get("content-type") || "" } });
    } catch (err) { if (i === 2) throw err; }
    await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
  }
}

// Card data is kept gzip-compressed (about a third of the size) and unpacked when it's used. x-hash is the fingerprint of the
// file's content; x-tag keeps the server's ETag (or Last-Modified), used only when the site has no fingerprint list.
const tagOf = (r) => r.headers.get("etag") || r.headers.get("last-modified") || "";
async function hashOf(body) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
  return [...d.slice(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function packed(body, tag, hash) {
  const headers = { "content-type": "application/json", "x-tag": tag, "x-hash": hash };
  if (typeof CompressionStream === "undefined") return new Response(body, { headers });
  return new Response(new Response(body).body.pipeThrough(new CompressionStream("gzip")), { headers: { ...headers, "x-gz": "1" } });
}
/** Saves one downloaded card data file. A download that was cut off fails here and leaves the saved copy as it was. */
async function saveData(key, r) {
  const body = await r.arrayBuffer();
  await (await caches.open(DATA_CACHE)).put(key, packed(body, tagOf(r), await hashOf(body)));
}
async function firstArt(key) {
  const c = await caches.open(ART);
  if (await c.match(key, ANY)) return;
  const r = await fetch(key);
  if (r.ok) await c.put(key, r);
}
/** Drops the opening videos of earlier versions. */
async function oldVideos() {
  const c = await caches.open(ART), base = self.registration.scope;
  for (const k of await c.keys()) if (k.url.startsWith(base + "media/") && k.url !== base + VIDEO) await c.delete(k);
}
async function firstSave(key) {
  if (await (await caches.open(DATA_CACHE)).match(key)) return;
  const r = await fetch(key);
  if (r.ok) await saveData(key, r);
}

/** A card data file's saved copy: from the last visit, or from "Save for offline". */
const savedData = async (key) => (await (await caches.open(DATA_CACHE)).match(key, ANY)) || (await caches.open(SAVED)).match(key, ANY);

// The site's fingerprint list, asked for once a minute at most (usually a tiny 304 answer). null: the site has none, or it can't
// be read. Fails when there's no connection.
let list = null, listAt = 0, asking = null;
function versions() {
  if (listAt && Date.now() - listAt < 60e3) return Promise.resolve(list);
  return (asking ||= (async () => {
    const r = await fetch(new URL("data-versions.json", self.registration.scope).href, { cache: "no-cache" });
    if (!r.ok && r.status !== 404) throw new Error(`data-versions.json: HTTP ${r.status}`);
    const text = r.ok ? await r.text() : "";
    let files = null;
    try { files = JSON.parse(text).files; } catch { /* no list */ }
    list = files && typeof files === "object" ? files : null; listAt = Date.now();
    return list;
  })().finally(() => { asking = null; }));
}

const refreshing = new Map();
/** Checks one saved card data file in the background; if the site's copy is different, saves that and tells the open pages. */
function refreshData(key) {
  if (refreshing.has(key)) return refreshing.get(key);
  const p = (async () => {
    const files = await versions(), want = files?.[key.slice(self.registration.scope.length)];
    const c = await caches.open(DATA_CACHE), hit = await savedData(key);
    if (!hit) return;
    const tag = hit.headers.get("x-tag") || "";
    let have = hit.headers.get("x-hash") || "", r;
    if (files) {
      if (typeof want !== "string" || want === have) return; // a file the site doesn't have right now keeps its saved copy
      if (!have) { // saved by an earlier app version: fingerprint it here instead of downloading it again
        const body = await unpacked(hit).arrayBuffer();
        have = await hashOf(body);
        if (have === want) { await c.put(key, packed(body, tag, have)); return; }
      }
      r = await fetch(`${key}?v=${want}`, { cache: "no-store" }); // ?v= so no server on the way answers with an older copy
    } else {
      const ask = !tag ? {} : /^(W\/)?"/.test(tag) ? { "if-none-match": tag } : { "if-modified-since": tag };
      r = await fetch(key, { cache: "no-store", headers: ask });
      if (r.status === 304 || (tag && tagOf(r) === tag)) return;
    }
    if (!r.ok) return;
    const body = await r.arrayBuffer(), got = await hashOf(body);
    if (got === have) return;
    // not the listed content (a deploy just happened, or a damaged download): kept only if it's whole
    if (got !== want) JSON.parse(new TextDecoder().decode(body));
    await c.put(key, packed(body, tagOf(r), got));
    for (const w of await self.clients.matchAll({ type: "window" })) w.postMessage({ type: "data-updated", path: new URL(key).pathname });
  })().catch(() => { /* offline or slow: keep the saved copy */ }).finally(() => refreshing.delete(key));
  refreshing.set(key, p);
  return p;
}
function unpacked(hit) {
  if (!hit || !hit.headers.get("x-gz")) return hit;
  return new Response(hit.body.pipeThrough(new DecompressionStream("gzip")), { headers: { "content-type": "application/json" } });
}

let trimming = false;
/** Drops the oldest card pictures past MAX_IMAGES. When the browser has no space left for a new one (full), at least a quarter of them
 * goes, so the collection itself can still be saved: browsers count each picture from another site as several megabytes. */
async function trimImages(full = false) {
  if (trimming) return;
  trimming = true;
  try {
    const c = await caches.open(IMG_CACHE), keys = await c.keys();
    for (const k of keys.slice(0, Math.max(full ? Math.ceil(keys.length / 4) : 0, keys.length - MAX_IMAGES))) await c.delete(k);
  } catch { /* trimming is best effort */ }
  trimming = false;
}

const url0 = (u) => u.origin + u.pathname; // an address without its ?query
const ANY = { ignoreVary: true };

/** The opening video from its saved copy. Browsers ask for videos in parts (a Range header), so the part asked for is cut out here;
 * Safari accepts nothing else. Not saved yet: straight from the network, and saved for the next start. */
async function video(e, key) {
  const range = e.request.headers.get("range"), hit = await (await caches.open(ART)).match(key, ANY);
  if (!hit) { e.waitUntil(later().then(() => firstArt(key)).catch(() => {})); return fetch(e.request); }
  const m = /^bytes=(\d*)-(\d*)$/.exec(range || "");
  if (!m || (!m[1] && !m[2])) return hit;
  const body = await hit.arrayBuffer(), size = body.byteLength;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (from > to) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  return new Response(body.slice(from, to + 1), { status: 206, headers: { "content-type": "video/mp4", "accept-ranges": "bytes", "content-range": `bytes ${from}-${to}/${size}`, "content-length": String(to - from + 1) } });
}
/** A few seconds from now: checking for newer files waits until the app has started, so it doesn't slow the start. */
const later = () => new Promise((res) => setTimeout(res, 4000));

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
        const big = (await caches.open(SAVED).then((s) => s.match(full, ANY))) || (await c.match(full, ANY));
        if (big) return big;
      }
      const r = await fetch(e.request);
      if (r.ok || r.type === "opaque") {
        c.put(e.request, r.clone()).then(() => { if (Math.random() < 0.05) trimImages(); }).catch(() => trimImages(true));
      }
      return r;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return; // other sites (sync) go straight to the network
  if (url.pathname.endsWith(".mp4")) { e.respondWith(video(e, url0(url))); return; }
  if (e.request.headers.has("range")) return;
  const isData = url.pathname.includes("/data/") || url.pathname.includes("/mtg/") || url.pathname.includes("/fab/") || url.pathname.includes("/sorcery/") || url.pathname.includes("/onepiece/") || url.pathname.includes("/pokemon/") || url.pathname.includes("/cyberpunk/") || url.pathname.includes("/lorcana/");
  if (isData && e.request.cache !== "no-store") {
    // saved copy first (this game's data from the last visit), checked for a newer one in the background
    const key = url0(url);
    e.respondWith((async () => {
      const hit = await savedData(key);
      if (hit) { e.waitUntil(refreshData(key)); return unpacked(hit); }
      const r = await fetch(e.request);
      if (r.ok) e.waitUntil(saveData(key, r.clone()).catch(() => {}));
      return r;
    })());
  } else if (isData) {
    // "Save for offline" downloads its own copy
    e.respondWith(fetch(e.request).catch(async () => unpacked(await savedData(url0(url)))));
  } else {
    // app files: this version's saved copy, changed only by the next version. The site's other files and its own pictures: saved copy
    // first, checked for a newer one once the app has started
    const key = url0(url), store = isArt(key.slice(self.registration.scope.length)) ? ART : VERSION, print = PRINT_OF.get(key);
    // no-cache: ask the site whether the file changed, so the browser's own copy can't hold back an update
    const net = async () => {
      const r = e.request.mode === "navigate" ? await fetch(e.request) : await fetch(e.request, { cache: "no-cache" });
      if (r.ok) {
        const copy = r.clone(), same = print ? r.clone().arrayBuffer().then(hashOf).then((h) => h === print) : Promise.resolve(true);
        e.waitUntil(same.then((ok) => ok && caches.open(store).then((c) => c.put(key, copy))).catch(() => {}));
      }
      return r;
    };
    e.respondWith(caches.open(store).then((c) => c.match(key, ANY)).then((hit) => {
      if (!hit) return net();
      if (print === undefined) e.waitUntil(later().then(net).catch(() => { /* offline: the saved copy stays */ }));
      return hit;
    }));
  }
});
