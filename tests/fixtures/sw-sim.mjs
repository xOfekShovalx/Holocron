// Runs the real sw.js against a small stand-in for GitHub Pages, the browser's own cache and the saved copies, and counts what
// is downloaded. Like GitHub Pages, a deploy gives every file a new ETag, changed or not.
import vm from "node:vm";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";

export const SCOPE = "https://example.org/Holocron/";
const enc = (x) => (Buffer.isBuffer(x) ? x : Buffer.from(typeof x === "string" ? x : JSON.stringify(x)));
export const print = (x) => createHash("sha256").update(enc(x)).digest("hex").slice(0, 16);

export class Site {
  files = new Map(); n = 0; withList = true; offline = false; cut = new Set(); now = 1e12; log = [];
  /** Publishes: the files given replace or add to the ones there, everything gets a new ETag. */
  deploy(files = {}) {
    this.n++;
    for (const [k, v] of Object.entries(files)) if (v == null) this.files.delete(k); else this.files.set(k, enc(v));
    this.files.delete("data-versions.json");
    if (this.withList) this.files.set("data-versions.json", enc({ files: Object.fromEntries([...this.files].filter(([k]) => /^(data|mtg|fab|sorcery|onepiece|pokemon)\//.test(k)).map(([k, v]) => [k, print(v)])) }));
  }
  /** One request over the network; cond is the ETag the browser sends along. */
  get(url, cond) {
    if (this.offline) throw new TypeError("Failed to fetch");
    const path = url.slice(SCOPE.length).split("?")[0], body = this.files.get(path), etag = `"${this.n}-${body?.length}"`;
    if (!body) { this.log.push({ path, status: 404, bytes: 0 }); return new Response("", { status: 404 }); }
    if (cond === etag) { this.log.push({ path, status: 304, bytes: 0 }); return new Response(null, { status: 304, headers: { etag } }); }
    this.log.push({ path, status: 200, bytes: gzipSync(body, { level: 6 }).length });
    const half = this.cut.has(path);
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(half ? body.subarray(0, body.length >> 1) : body)); if (half) c.error(new TypeError("network error")); else c.close(); } });
    return new Response(stream, { status: 200, headers: { etag, "content-type": "application/json" } });
  }
  /** What was downloaded since the last call: {path: times}, and .bytes (gzipped) in all. */
  taken(only = /\.json$/) {
    const out = {}; let bytes = 0;
    for (const x of this.log) if (x.status === 200 && only.test(x.path)) { bytes += x.bytes; if (x.path !== "data-versions.json") out[x.path] = (out[x.path] || 0) + 1; }
    this.log = [];
    Object.defineProperty(out, "bytes", { value: bytes, enumerable: false });
    return out;
  }
}

/** One browser: its HTTP cache, its saved copies and its open pages. */
export class Device {
  constructor(site) {
    this.site = site; this.http = new Map(); this.stores = new Map(); this.messages = []; this.worker = null; this.looked = [];
    const abs = (r) => new URL(typeof r === "string" ? r : r.url, SCOPE).href;
    const bare = (u) => u.split("?")[0];
    const open = (name) => {
      if (!this.stores.has(name)) this.stores.set(name, new Map());
      const m = this.stores.get(name);
      const c = {
        match: async (r, o = {}) => { const u = abs(r); this.looked.push([name, o.ignoreSearch ? "every entry" : u]); for (const [k, v] of m) if (k === u || (o.ignoreSearch && bare(k) === bare(u))) return new Response(v.body, { headers: v.headers }); },
        put: async (r, res) => { const body = Buffer.from(await res.arrayBuffer()); m.set(abs(r), { body, headers: [...res.headers] }); },
        delete: async (r) => m.delete(abs(r)), keys: async () => [...m.keys()].map((url) => ({ url })),
        addAll: async (rs) => { const got = await Promise.all(rs.map((r) => this.fetch(r))); if (got.some((r) => !r.ok)) throw new TypeError("addAll"); await Promise.all(rs.map((r, i) => c.put(r, got[i]))); },
      };
      return c;
    };
    this.caches = { open: async (n) => open(n), keys: async () => [...this.stores.keys()], delete: async (n) => this.stores.delete(n),
      match: async (r, o) => { this.looked.push(["every cache", abs(r)]); for (const n of this.stores.keys()) { const hit = await open(n).match(r, o); if (hit) return hit; } } };
  }
  /** fetch() as a page without a worker, or the worker itself, sees it: through the browser's HTTP cache (10 minutes fresh). */
  async fetch(r, init = {}) {
    const url = new URL(typeof r === "string" ? r : r.url, SCOPE).href, mode = init.cache || r.cache || "default", own = init.headers?.["if-none-match"];
    if (mode === "no-store") return this.site.get(url, own);
    const have = mode === "reload" ? null : this.http.get(url);
    const again = () => new Response(have.body, { headers: have.headers });
    if (have && mode === "default" && this.site.now - have.at < 600e3) return again();
    const res = this.site.get(url, have && new Headers(have.headers).get("etag"));
    if (res.status === 304) { have.at = this.site.now; return again(); }
    if (!res.ok) return res;
    const [a, b] = res.body.tee(), headers = [...res.headers];
    const kept = new Response(b).arrayBuffer().then((body) => this.http.set(url, { body: Buffer.from(body), headers, at: this.site.now })).catch(() => {});
    (this.busy ||= new Set()).add(kept); kept.then(() => this.busy.delete(kept));
    return new Response(a, { headers });
  }
  /** Starts a worker from this sw.js source, as the browser does when the file changed. */
  async install(src) {
    const on = {}, site = this.site;
    const self = { addEventListener: (t, f) => { on[t] = f; }, location: new URL("sw.js", SCOPE), registration: { scope: SCOPE }, skipWaiting: async () => {},
      clients: { claim: async () => {}, matchAll: async () => [{ postMessage: (m) => this.messages.push(m.path.slice("/Holocron/".length)) }] } };
    class Req { constructor(u, o = {}) { this.url = new URL(u, SCOPE).href; this.method = "GET"; this.cache = o.cache || "default"; this.mode = "cors"; this.headers = new Headers(); } }
    vm.runInNewContext(src, { self, caches: this.caches, fetch: (r, i) => this.fetch(r, i), Request: Req, Response, URL, TextDecoder, Uint8Array, crypto, CompressionStream, DecompressionStream, console,
      Date: { now: () => site.now }, Math, JSON, Object, Promise, Set, Map, Error, Number, String, setTimeout: (f) => setTimeout(f, 0) });
    const worker = { on, Req, waits: [] };
    const ev = { waitUntil: (p) => worker.waits.push(p) };
    on.install(ev); await this.settle(worker); on.activate(ev); await this.settle(worker);
    return (this.worker = worker);
  }
  async settle(w = this.worker) { while (w.waits.length) await Promise.all(w.waits.splice(0)); while (this.busy?.size) await Promise.all(this.busy); }
  /** The page asks for a card data file, as fetchJson in app.js does. Fails when the download is cut off. */
  async read(path, cache = "no-cache") {
    const w = this.worker;
    if (!w) return (await this.fetch(path, { cache })).json();
    const e = { request: new w.Req(path, { cache }), waitUntil: (p) => w.waits.push(p), respondWith: (p) => { e.answer = p; } };
    w.on.fetch(e);
    return (await e.answer).json();
  }
  /** Any file the page asks for, as it arrives (range: the Range header of a video request). Pictures from other sites too. */
  async ask(url, { range, mode = "no-cors" } = {}) {
    const w = this.worker, request = new w.Req(url);
    request.mode = mode; if (range) request.headers.set("range", range);
    const e = { request, waitUntil: (p) => w.waits.push(p), respondWith: (p) => { e.answer = p; } };
    w.on.fetch(e);
    return e.answer ? await e.answer : null;
  }
  /** Opens a game: reads its files, then lets the background checks finish. */
  async open(paths) { const out = await Promise.all(paths.map((p) => this.read(p))); await this.settle(); return out; }
  saved(path) { return this.stores.get("collector-data-v1")?.get(SCOPE + path); }
  news() { return this.messages.splice(0).sort(); }
}
