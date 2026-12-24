// "Save for offline": keeps the pictures (and for Magic, the card data) of one binder or deck on the device,
// in a cache that is never trimmed and survives app updates. sw.js serves pictures from it first.
// A spec describes what to save: {key, name, pics: [url], data: [path]}.

export const SAVED = "collector-saved-v1";
const PREF = "offlineItems"; // [{key, name, urls}] what was saved, so removing one keeps pictures another still uses

// Pictures are saved shrunk to 680 px WebP through the wsrv.nl image service (the picture servers don't let a
// page convert them itself); if that fails, the original picture is saved. Card data is saved gzip-compressed.
// Average saved sizes, measured (bytes):
const AVG = { "cdn.swu-db.com": 54e3, "cdn.svc.asmodee.net": 54e3, "cards.scryfall.io": 71e3, "legendstory-production-s3-public.s3.amazonaws.com": 50e3, "xofekshovalx.github.io": 45e3, "tcgplayer-cdn.tcgplayer.com": 30e3, "assets.tcgdex.net": 60e3 };
const DATA_AVG = { "mtg/cards.json": 3.8e6, "mtg/sets.json": 10e3, "fab/cards.json": 2.1e6, "fab/prices.json": 400e3, "sorcery/cards.json": 900e3, "sorcery/prices.json": 150e3, "onepiece/cards.json": 2.5e6, "onepiece/prices.json": 200e3, "cyberpunk/cards.json": 90e3, "cyberpunk/prices.json": 12e3, "lorcana/cards.json": 1.5e6, "lorcana/prices.json": 100e3, "pokemon/cards.json": 2.2e6, "pokemon/prices.json": 1.2e6, "pokemon/text.json": 3.9e6 };
const dataSize = (p) => DATA_AVG[p] ?? 8e3; // one Magic set file

/** The shrunk-picture address for a card picture. Pure, for tests. */
export const smallUrl = (u) => `https://wsrv.nl/?url=${encodeURIComponent(u)}&w=680&h=680&fit=inside&output=webp&q=80`;

/** Sorcery pictures are already small WebP files on this site's own host, so they are saved as they are. */
const isSmall = (u) => u.startsWith("https://xofekshovalx.github.io/collector-sorcery-images/");
async function getPicture(u) {
  if (isSmall(u)) { const r = await fetch(u, { cache: "no-store" }); return r.ok ? r : null; }
  try {
    const r = await fetch(smallUrl(u), { mode: "cors", cache: "no-store" });
    // a fresh response, so the saved copy carries no wsrv.nl address of its own
    if (r.ok) return new Response(await r.blob(), { headers: { "content-type": r.headers.get("content-type") || "image/webp" } });
  } catch { /* fall back to the original */ }
  const cors = u.startsWith("https://cards.scryfall.io/");
  const r = await fetch(u, { mode: cors ? "cors" : "no-cors", cache: "no-store" });
  return r.ok || r.type === "opaque" ? r : null;
}
async function getData(p) {
  const r = await fetch(p, { cache: "no-store" });
  if (!r.ok) return null;
  if (typeof CompressionStream === "undefined") return r;
  return new Response(r.body.pipeThrough(new CompressionStream("gzip")), { headers: { "content-type": "application/json", "x-gz": "1" } });
}

/** Estimated bytes for the given picture urls and data paths. Pure, for tests. */
export function estimate(pics, data = []) {
  let b = 0;
  for (const u of pics) { try { b += AVG[new URL(u).hostname] ?? 150e3; } catch { b += 150e3; } }
  for (const p of data) b += dataSize(p);
  return b;
}

/** "about 35 MB" style size. */
export function sizeText(b) {
  if (b < 1e6) return `${Math.max(1, Math.round(b / 1e3))} KB`;
  if (b < 1e9) return `${b < 10e6 ? (b / 1e6).toFixed(1) : Math.round(b / 1e6)} MB`;
  return `${(b / 1e9).toFixed(1)} GB`;
}

/** Urls in `mine` that no other saved item still needs. Pure, for tests. */
export function toRemove(mine, others) {
  const keep = new Set(others.flat());
  return mine.filter((u) => !keep.has(u));
}

export function install({ S, store, esc, plural, toast, renderModal }) {
  const ok = typeof caches !== "undefined";
  const items = async () => (await store.getPref?.(PREF).catch(() => null)) || S.prefs[PREF] || [];
  const setItems = (v) => { S.prefs[PREF] = v; return store.setPref(PREF, v); };

  async function missing(urls) {
    const c = await caches.open(SAVED), out = [];
    for (const u of urls) if (!(await c.match(u, { ignoreVary: true }))) out.push(u);
    return out;
  }

  /** Opens the offline dialog for a spec (or a promise of one, while Magic sets load). */
  async function open(specP) {
    S.modal = { kind: "offline", spec: null };
    renderModal();
    if (!ok) { S.modal = { kind: "info", title: "Save for offline", html: "<p>This browser can't keep files for offline use here. Open the site from its https address.</p>" }; renderModal(); return; }
    const spec = await specP;
    const [mp, md, saved, est] = await Promise.all([missing(spec.pics), missing(spec.data), items(), navigator.storage?.estimate?.().catch(() => null)]);
    if (S.modal?.kind !== "offline") return;
    S.modal = { kind: "offline", spec, missPics: mp, missData: md, isSaved: saved.some((x) => x.key === spec.key), quota: est?.quota || 0 };
    renderModal();
  }

  async function save() {
    const m = S.modal, { spec } = m;
    const todo = [...m.missData, ...m.missPics];
    m.busy = true; m.done = 0; m.total = todo.length; m.failed = 0;
    renderModal();
    navigator.storage?.persist?.().catch(() => {});
    const c = await caches.open(SAVED);
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const u = todo[i++];
        try {
          const r = u.startsWith("http") ? await getPicture(u) : await getData(u);
          if (r) await c.put(u, r); else m.failed++; // kept under the original address, which is what the app asks for
        } catch { m.failed++; }
        m.done++;
        if (S.modal === m && (m.done % 5 === 0 || m.done === m.total)) renderModal();
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const list = (await items()).filter((x) => x.key !== spec.key);
    await setItems([...list, { key: spec.key, name: spec.name, urls: [...spec.pics, ...spec.data] }]);
    const left = m.failed;
    if (S.modal === m) { S.modal = null; renderModal(); }
    toast(left ? `Saved, but ${plural(left, "file")} couldn't be downloaded. Try again with a better connection.` : `${spec.name} is saved for offline`);
  }

  async function remove() {
    const { spec } = S.modal;
    const list = await items(), mine = list.find((x) => x.key === spec.key);
    const others = list.filter((x) => x.key !== spec.key);
    const c = await caches.open(SAVED);
    for (const u of toRemove(mine ? mine.urls : [...spec.pics, ...spec.data], others.map((x) => x.urls))) await c.delete(u);
    await setItems(others);
    S.modal = null; renderModal();
    toast(`Offline copy of ${spec.name} removed`);
  }

  function modal(m) {
    if (!m.spec) return `<h2>Save for offline</h2><p class="muted">Checking what's already saved…</p>`;
    const { spec } = m, total = spec.pics.length, have = total - m.missPics.length;
    const need = estimate(m.missPics, m.missData), all = estimate(spec.pics, spec.data);
    const head = `<h2>Save for offline</h2><p><b>${esc(spec.name)}</b>: ${plural(total, "picture")}${spec.data.length ? " plus its card data" : ""}, about ${sizeText(all)} in all.</p>`;
    if (m.busy) return `${head}<p>Saving ${m.done} of ${m.total}…</p><progress max="${m.total}" value="${m.done}"></progress>
      <p class="muted">Keep this page open until it finishes.</p>`;
    const status = !m.missPics.length && !m.missData.length
      ? `<p class="ok">Everything is saved on this device. Pictures show without a connection.</p>`
      : `<p>${have ? `${have} already saved. ` : ""}Still to download: <b>about ${sizeText(need)}</b>.</p>`;
    const quota = m.quota ? `<p class="muted small">This browser lets the site keep up to about ${sizeText(m.quota)}. Saved copies stay through app updates; the phone may clear them only if it runs out of space.</p>` : "";
    const changed = m.isSaved && (m.missPics.length || m.missData.length) ? `<p class="muted small">Cards were added since it was saved; save again to include them.</p>` : "";
    return `${head}${status}${changed}${quota}
      <div class="actions">${m.isSaved || have ? `<button class="btn sec" data-act="offlineRemove">Remove offline copy</button>` : `<button class="btn sec" data-act="closeModal">Cancel</button>`}
      ${m.missPics.length || m.missData.length ? `<button class="btn" data-act="offlineSave">Save (about ${sizeText(need)})</button>` : `<button class="btn" data-act="closeModal">Done</button>`}</div>`;
  }

  return { open, modals: { offline: modal }, actions: { offlineSave: () => save(), offlineRemove: () => remove() } };
}
